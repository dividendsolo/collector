#!/usr/bin/env python3
"""Print one JSON snapshot of this machine's cron jobs and running agents.

The server runs it locally and on each remote machine over `ssh <host> python3 - '<config>' < collect.py`,
so it uses the standard library only. It reads Hermes's cron files (~/.hermes), the foreman's host-broken
markers, launchd (macOS), this user's plain crontab, systemd timers, ps, docker, git, the session files Claude
Code and Codex keep on this machine, the Briefs folder a cron job's emailed briefs are kept in, and the agents and
jobs a config.json `watch` entry names (a process, a coding-agent session, a launchd label, a log or a heartbeat
file), and changes nothing. With `brief <file>` as a second argument it prints one brief of that folder whole,
with `runs <profile>` it prints that profile's newest foreman runs on this machine, with `card-runs` the newest build
or review run of every card this machine has run, and with `crew-runs <from> <to>` it prints the run logs whose own end
time falls in that window, for the Crew page's replay.
"""
import glob
import json
import os
import platform
import plistlib
import re
import shutil
import socket
import sqlite3
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta, timezone

from readers import (arch_review as arch_reports, briefs, crontab, docker, foreman_runs as foreman_reads, hermes,
                     hermes_db, hermes_jobs as hermes_jobs_reader, inbox, job_log as job_log_reader, launchd,
                     network, notices, replay, run_effects as run_effects_reader, tools, ufw,
                     watch as watch_reader)

HOME = os.path.expanduser("~")
HERMES = os.path.join(HOME, ".hermes")
CONFIG = json.loads(sys.argv[1]) if len(sys.argv) > 1 else {}
LAUNCHD_PREFIXES = tuple(CONFIG.get("launchd_prefixes") or ())
OK_EXITS = CONFIG.get("ok_exits") or {}
WORK = CONFIG.get("work_script") or {}
WORK_SCRIPT = WORK.get("name") or "work script"
WORK_STEPS = os.path.expanduser(WORK["steps"]) if WORK.get("steps") else None
VERIFY_LABEL = CONFIG.get("verify_label")
REPOS = os.path.expanduser(CONFIG.get("repos_dir") or "~/code")


def enabled(feature):
    """Whether a feature's install answer allows it: off only when the answer is no."""
    return CONFIG.get(feature) != "no"


FOREMAN = os.path.expanduser(CONFIG["foreman_dir"]) if CONFIG.get("foreman_dir") and enabled("crew") else None
PAUSE_FILE = os.path.join(HERMES, "runs-paused")
WAITING_PROFILE = CONFIG.get("waiting_profile")
if not isinstance(WAITING_PROFILE, str) or not re.match(r"^[a-z0-9_.-]+$", WAITING_PROFILE):
    WAITING_PROFILE = None
WAITING_STEP = os.path.join(HERMES, WAITING_PROFILE, "step.json") if WAITING_PROFILE else None
GH_BACKOFF = os.path.join(HERMES, "state", "gh-backoff.json")
LABEL_FAILURES = os.path.join(HERMES, "label-failures")
HOST_BROKEN = "host-broken-"
PULL_DEPLOY_STATE = os.path.join(HERMES, "cron", "output", "pull-deploy", "state.json")
CARD_RUN_CARDS = 400
FOREMAN_RUN_STOP = 3 * 3600
RUN_FILE = foreman_reads.RUN_FILE


def cron_dirs():
    yield "default", os.path.join(HERMES, "cron")
    for d in sorted(glob.glob(os.path.join(HERMES, "profiles/*/cron"))):
        yield d.split("/")[-2], d


def open_db(path):
    """A Hermes SQLite file opened to read; `readers/hermes_db.py` holds the open and its older-SQLite fallback."""
    return hermes_db.open_read(path)


def run_counts(db, now):
    """job_id -> (runs in 1h, runs in 24h, failures in 24h), from Hermes's executions table."""
    if not os.path.exists(db):
        return {}
    since, hour = now - timedelta(hours=24), now - timedelta(hours=1)
    counts = {}
    try:
        con = open_db(db)
        rows = con.execute("select job_id, claimed_at, status from executions where claimed_at >= ?",
                           ((since - timedelta(hours=14)).strftime("%Y-%m-%d"),))
        for job_id, claimed, status in rows:
            try:
                at = datetime.fromisoformat(claimed)
            except ValueError:
                continue
            if at.tzinfo is None:
                at = at.astimezone()
            if at < since:
                continue
            h, d, f = counts.get(job_id, (0, 0, 0))
            counts[job_id] = (h + (at >= hour), d + 1, f + (status == "failed"))
        con.close()
    except sqlite3.Error:
        pass
    return counts


def recent_runs(db, state_db=None, keep=10, prompts=None):
    """`job_id` -> its last runs, newest first, the read `readers/run_effects.py` makes.

    The reader opens the executions table and, for each finished run, the Hermes session that ran it, so a run
    carries the effects its own tool calls name. `prompts` maps each agent job to its prompt, since only those jobs
    match a current `cron` session by time.
    """
    return run_effects_reader.read_runs(db, state_db=state_db, keep=keep, prompts=prompts)[0]


def run_effects(state_db, session_id):
    """What one finished run changed, the read `readers/run_effects.py` makes."""
    return run_effects_reader.session_effects(state_db, session_id)[0]


def read_text(path, limit=20000):
    """A script's source for the job page, or None when it is missing or not text."""
    try:
        if not os.path.isfile(path) or os.path.getsize(path) > 200000:
            return None
        with open(path, errors="replace") as f:
            return f.read(limit)
    except OSError:
        return None


def script_size(path):
    """The whole script's lines and characters, also when the page shows only its start."""
    text = read_text(path, 10**6) if path else None
    return {"script_chars": len(text), "script_lines": text.count("\n") + (not text.endswith("\n"))} if text else {}


def job_log(home, job, body):
    """Why a failed run failed, as the job itself wrote it: the reader names the file it read and the last lines the
    file holds, and the row shows the path the page shows."""
    found, _ = job_log_reader.read(home, job, body)
    if not found.get("log"):
        return {}
    row = {"log_path": run_effects_reader.shown_path(found["log"])}
    if found.get("last_output"):
        row["last_output"] = found["last_output"]
    return row


def script_path(home, script):
    """Hermes runs a job's script from <HERMES_HOME>/scripts; a profile's home is its own folder."""
    if not script:
        return None
    script = os.path.expanduser(script.split()[0])
    if os.path.isabs(script):
        return script
    for base in (home, HERMES):
        path = os.path.join(base, "scripts", script)
        if os.path.exists(path):
            return path
    return os.path.join(home, "scripts", script)


def job_details(home, job):
    """What one job's row needs beyond its `jobs.json` record: its script's path, text and size, why a failed run
    failed, and the text of each dry-run report its script wrote."""
    path = script_path(home, job.get("script"))
    body = read_text(path) if path else None
    reports = [read_text(file) for file in hermes_jobs_reader.report_paths(home, job.get("script"))]
    detail = {"script": {"script_path": path, "script_body": body, **script_size(path)},
              "reports": [text for text in reports if text]}
    if hermes_jobs_reader.failed(job):
        detail["log"] = job_log(home, job, body)
    return detail


def hermes_jobs(now):
    """Every Hermes profile's cron jobs on this machine, none when the install answered no to Hermes."""
    if not enabled("hermes"):
        return []
    jobs = []
    for profile, folder in cron_dirs():
        path = os.path.join(folder, "jobs.json")
        if not os.path.exists(path):
            continue
        with open(path) as f:
            listed, reason = hermes.read(f.read())
        if reason in (hermes.NOT_JSON, hermes.NO_LIST):
            raise ValueError(f"{path}: {reason}")
        home = os.path.dirname(folder)
        prompts = {j.get("id"): j.get("prompt") or "" for j in listed if not j.get("no_agent")}
        counts = run_counts(os.path.join(folder, "executions.db"), now)
        history = recent_runs(os.path.join(folder, "executions.db"), state_db=os.path.join(home, "state.db"),
                              prompts=prompts)
        details = {j.get("id"): job_details(home, j) for j in listed}
        rows, _ = hermes_jobs_reader.read(profile, listed, counts, history, details)
        jobs.extend(rows)
    return jobs


LAUNCHD_START = re.compile(r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})Z \S.* started$", re.M)
LAUNCHD_TAIL = 1_048_576


def launchd_times(logs, interval, running=False):
    """When a launchd job last started, from its log, and when it starts next. launchd counts `StartInterval` from
    the end of a run, so the next start is one interval after the log's last write, and a run that is going has no
    next start yet."""
    for path in logs:
        starts = LAUNCHD_START.findall(tools.tail_text(path, size=LAUNCHD_TAIL))
        if starts:
            last = datetime.strptime(starts[-1], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)
            out = {"last_run_at": last.isoformat(), "failure_streak": None}
            if interval and not running:
                ended = max(last, datetime.fromtimestamp(int(os.path.getmtime(path)), timezone.utc))
                out["next_run_at"] = (ended + timedelta(seconds=interval)).isoformat()
            return out
    return {}


def launchd_jobs():
    if platform.system() != "Darwin":
        return []
    exits, _ = launchd.read(read_command(["launchctl", "list"]) or "")
    jobs = []
    for path in sorted(glob.glob(os.path.join(HOME, "Library/LaunchAgents/*.plist"))):
        label = os.path.basename(path)[:-6]
        if LAUNCHD_PREFIXES and not label.startswith(LAUNCHD_PREFIXES):
            continue
        try:
            p = plistlib.load(open(path, "rb"))
        except Exception:
            continue
        if not isinstance(p, dict):
            continue
        if p.get("StartInterval"):
            schedule = f"every {p['StartInterval'] // 60} min"
        elif p.get("StartCalendarInterval"):
            schedule = json.dumps(p["StartCalendarInterval"])
        elif p.get("KeepAlive"):
            schedule = "always on"
        else:
            schedule = "at login"
        pid, status = exits.get(label, ("", None))
        args = p.get("ProgramArguments") or [p.get("Program", "")]
        ssh_host = args[-1].split("@")[-1] if args and os.path.basename(args[0]) == "ssh" else ""
        jobs.append({
            "scheduler": "launchd",
            "ssh_host": ssh_host,
            "id": label,
            "name": label.split(".", 2)[-1],
            "schedule": schedule,
            "state": "not loaded" if status is None else ("running" if pid not in ("", "-") else "scheduled"),
            "enabled": status is not None,
            "script": os.path.basename(next(iter(args[-1].split()), "")) if args else "",
            "agent": False,
            "last_run_at": None,
            "last_status": None if status is None else ("ok" if status == "0" or pid not in ("", "-") else OK_EXITS.get(label, {}).get(status) or f"exit {status}"),
            "last_error": "",
            "next_run_at": None,
            "failure_streak": 0,
            "runs_1h": None,
            "runs_24h": None,
            "fails_24h": None,
            "plist": path,
            "command": " ".join(args),
            "logs": list(dict.fromkeys(x for x in (p.get("StandardOutPath"), p.get("StandardErrorPath")) if x)),
            "script_path": next((a for a in args if a.startswith("/") and a.endswith((".sh", ".py", ".rb", ".js"))), None),
        })
        jobs[-1].update(launchd_times(jobs[-1]["logs"], p.get("StartInterval"),
                                      running=jobs[-1]["state"] == "running"))
        jobs[-1]["script_body"] = read_text(jobs[-1]["script_path"]) if jobs[-1]["script_path"] else None
        jobs[-1].update(script_size(jobs[-1]["script_path"]))
    return jobs


def read_command(cmd, timeout=10):
    """One read-only command's output, or None when the tool is not on this machine, the command fails or it
    hangs. No tool is not an error: a Mac has no systemctl, and `crontab -l` exits 1 with no crontab."""
    try:
        done = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return done.stdout if done.returncode == 0 else None


def together(*reads):
    """What each of `reads` returns, in their order, all run at once: nearly all of a read is waiting for another
    program to answer. The first one that raises raises here, as it would in a plain call."""
    with ThreadPoolExecutor(max_workers=len(reads)) as pool:
        return [asked.result() for asked in [pool.submit(read) for read in reads]]


def timer_units(listed):
    """`systemctl list-timers --all` output -> [(timer, the unit it starts)], as systemd lists them. The columns
    are NEXT, LEFT, LAST, PASSED, UNIT, ACTIVATES; a unit name holds no space, so the two are found by name."""
    out = []
    for line in listed.splitlines():
        f = line.split()
        i = next((n for n, word in enumerate(f) if word.endswith(".timer")), None)
        if i is None:
            continue
        out.append((f[i], f[i + 1] if i + 1 < len(f) and f[i + 1] != "-" else ""))
    return out


def show_blocks(text):
    """`systemctl show <unit>...` output -> [(unit, its property lines)], in the order asked: systemd writes
    `Id=` first and a blank line between one unit and the next."""
    out = []
    for line in (text or "").splitlines():
        if line.startswith("Id="):
            out.append((line[3:], []))
        elif out and "=" in line:
            out[-1][1].append(line)
    return [(unit, "\n".join(lines)) for unit, lines in out]


def show_value(block, key, default=""):
    """One property out of a `systemctl show` block, or `default` when the unit does not carry it."""
    m = re.search(rf"^{re.escape(key)}=(.*)$", block, re.M)
    return m.group(1).strip() if m else default


def timer_time(text, tz):
    """A `systemctl show` time ("Fri 2026-10-23 18:10:00 UTC") as ISO in the machine's own zone, or None when a
    timer never ran or only counts seconds since boot. systemd writes these as text, in the machine's local
    time, so the day name and the zone at the end are read past rather than parsed."""
    f = (text or "").split()
    if len(f) < 3:
        return None
    try:
        at = datetime.strptime(" ".join(f[1:3]), "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None
    return at.replace(tzinfo=tz).isoformat()


SPAN_SECONDS = {"y": 31557600, "month": 2629800, "w": 604800, "d": 86400, "h": 3600, "min": 60, "s": 1,
                "ms": 1e-3, "us": 1e-6}


def timer_next(block, uptime, now):
    """A timer's next run. One that counts from its last run (OnUnitInactiveSec) has no calendar time: systemd
    gives seconds since boot instead ("1w 3h 3min 7.04s"), read against this machine's own uptime."""
    at = timer_time(show_value(block, "NextElapseUSecRealtime"), now.tzinfo)
    if at:
        return at
    spans = re.findall(r"([\d.]+)(month|min|ms|us|y|w|d|h|s)\b", show_value(block, "NextElapseUSecMonotonic"))
    if not spans:
        return None
    due = sum(float(n) * SPAN_SECONDS[unit] for n, unit in spans)
    return (now + timedelta(seconds=due - uptime)).replace(microsecond=0).isoformat()


def service_status(status, result):
    """A systemd service's last exit as the page's last status: "ok" when it worked, and otherwise why not
    ("exit 1", "timeout"), so a run that failed shows as failed. systemd's Result is the verdict: a unit can list
    a non-zero exit as success (fwupd-refresh exits 2 for "nothing new", SuccessExitStatus=2)."""
    if not status:
        return None
    if result == "success":
        return "ok"
    if status != "0":
        return f"exit {status}"
    return "ok" if result in ("", "success") else result


def parse_timers(listed, timers_show, services_show, now):
    """The rows for the timers in a `systemctl list-timers --all` listing: each one's next and last run from
    `systemctl show <timer>`, and the last exit of the service it starts from `systemctl show <service>`."""
    timers = dict(show_blocks(timers_show))
    services = dict(show_blocks(services_show))
    jobs = []
    for unit, service in timer_units(listed):
        block, service_block = timers.get(unit, ""), services.get(service, "")
        active = show_value(block, "ActiveState")
        specs = [s.strip() for s in re.findall(r"OnCalendar=([^;]*)", block) if s.strip()]
        ran = show_value(service_block, "ExecMainExitTimestamp")
        jobs.append({
            "scheduler": "systemd",
            "id": unit,
            "name": unit[: -len(".timer")],
            "schedule": " ; ".join(specs),
            "schedule_raw": " ; ".join(specs),
            "state": "running" if show_value(service_block, "ActiveState") == "activating" else active,
            "enabled": active != "inactive",
            "script": service,
            "agent": False,
            "last_run_at": timer_time(show_value(block, "LastTriggerUSec"), now.tzinfo),
            "last_status": service_status(show_value(service_block, "ExecMainStatus"),
                                          show_value(service_block, "Result")) if ran else None,
            "last_error": "",
            "next_run_at": timer_next(block, time.monotonic(), now),
            "failure_streak": 0,
            "runs_1h": None,
            "runs_24h": None,
            "fails_24h": None,
            "history": True,
            "unit": unit,
            "service": service,
            "runs": [],
        })
    return jobs


def in_container():
    return os.path.exists("/.dockerenv") or os.path.exists("/run/.containerenv")


def crontab_jobs(now):
    """This user's plain crontab. No crontab is not an error: `crontab -l` says "no crontab for <user>" on
    stderr and exits 1, which `read_command` reads as nothing to show. Inside a container the crontab is the
    image's own (Alpine's `run-parts /etc/periodic/...`), not a job on any machine, so it shows nothing."""
    if in_container():
        return []
    rows, _ = crontab.read(read_command(["crontab", "-l"]) or "", now)
    return rows


def scheduled_jobs(now):
    """This user's own scheduled jobs: the LaunchAgents in their own folder, never Apple's own, and their plain
    crontab. `scheduled` no answers the install's question with no: none of either shows."""
    if not enabled("scheduled"):
        return []
    return launchd_jobs() + crontab_jobs(now)


def systemd_jobs(now):
    """Every systemd timer on this machine, the system's and this user's, each with its next run, its last run
    and the last exit of the service it starts. A machine with no systemd, or none running (a Mac, a
    container), has no timers and shows no error."""
    system, own = together(lambda: scope_timers([], now), lambda: scope_timers(["--user"], now))
    return system + own


def scope_timers(scope, now):
    """The timers of one systemd: the system's (`[]`) or this user's (`["--user"]`)."""
    listed = read_command(["systemctl", *scope, "list-timers", "--all", "--no-pager", "--no-legend"])
    units = timer_units(listed or "")
    if not units:
        return []
    services = sorted({s for _, s in units if s})
    timers, exits = together(
        lambda: read_command(["systemctl", *scope, "show", "--no-pager",
                              "-p", "Id", "-p", "ActiveState", "-p", "TimersCalendar",
                              "-p", "NextElapseUSecRealtime", "-p", "NextElapseUSecMonotonic",
                              "-p", "LastTriggerUSec",
                              *[u for u, _ in units]]),
        lambda: read_command(["systemctl", *scope, "show", "--no-pager",
                              "-p", "Id", "-p", "ActiveState", "-p", "ExecMainStatus", "-p", "Result", "-p", "ExecMainExitTimestamp",
                              *services]))
    return parse_timers(listed, timers or "", exits or "", now)


DOCKER_BINS = ("docker", "/usr/local/bin/docker", "/opt/homebrew/bin/docker")


def docker_jobs(now):
    """The containers on this machine's engine, when a Collector in a container reads its host (the read
    asks for `containers`): launchd cannot see the services that start them, so Docker names each service and
    its state. A Collector on the host leaves container services to launchd and systemd, and a machine with no
    Docker shows no rows. A Mac gives an ssh command a short PATH, so the usual install places are tried too."""
    if not CONFIG.get("containers"):
        return []
    for binary in DOCKER_BINS:
        listed = read_command([binary, "ps", "--all", "--quiet"])
        if listed is not None:
            break
    else:
        return []
    ids = listed.split()
    if not ids:
        return []
    skip = (f"{VERIFY_LABEL}.run",) if VERIFY_LABEL else ()
    rows, _ = docker.read(read_command([binary, "inspect", *ids], timeout=20) or "", now, skip)
    return rows


def git_facts(directory):
    """(branch, top level) of the checkout a folder belongs to, or (None, None) when it is in none."""
    if not directory:
        return (None, None)
    try:
        out = subprocess.run(["git", "-C", directory, "rev-parse", "--abbrev-ref", "HEAD", "--show-toplevel"],
                             capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        return (None, None)
    lines = out.stdout.splitlines() if out.returncode == 0 else []
    branch = lines[0].strip() if lines and lines[0].strip() != "HEAD" else None
    return (branch, lines[1].strip() if len(lines) > 1 else None)


LSOF = next((p for p in ("/usr/sbin/lsof", "/usr/bin/lsof") if os.path.exists(p)), "lsof")


def process_cwd(pid):
    """One process's working directory: /proc on Linux, lsof elsewhere (macOS has no /proc)."""
    proc = f"/proc/{pid}/cwd"
    if os.path.exists(proc):
        try:
            return os.readlink(proc)
        except OSError:
            return None
    try:
        out = subprocess.run([LSOF, "-a", "-p", str(pid), "-d", "cwd", "-Fn"],
                             capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.SubprocessError) as error:
        return tools.cwd_lsof("", str(error))[0]
    return tools.cwd_lsof(out)[0]


def process_table(own=None):
    """Every process on this machine, from two `ps` reads the whole snapshot shares, as the texts its readers take:
    `commands` (pid, etime, command), `args` (pid, command) and `details` (pid, ppid, user, etime, comm), with
    `ttys`, pid -> the terminal it runs on (`??` on macOS and `?` on Linux for none), and `links`, each (pid, ppid).
    A command and its terminal come from the same read, so a session is never left without the terminal it runs on
    because a second read did not hold that pid (collector#65).

    A process that is its own parent says nothing: read as a parent it would only make a loop. This program's own
    children are left out of the commands: one caught before it starts its own program still carries this program's
    command line, config and all, and a watched name in that config would read as running."""
    own = str(own or os.getpid())
    wide, full = together(
        lambda: read_command(["ps", "-axo", "pid=,ppid=,user=,etime=,comm="]),
        lambda: read_command(["ps", "-axo", "pid=,ppid=,tty=,etime=,command="]))
    commands, args, details, ttys, links = [], [], [], {}, []
    for line in (full or "").splitlines():
        parts = line.split(None, 4)
        if len(parts) < 5 or parts[1] == own:
            continue
        pid, ppid, tty, etime, command = parts
        ttys[pid] = tty
        commands.append(f"{pid} {etime} {command}")
        args.append(f"{pid} {command}")
        if pid != ppid:
            links.append((pid, ppid))
    for line in (wide or "").splitlines():
        parts = line.split(None, 4)
        if len(parts) == 5:
            pid, ppid, user, etime, comm = parts
            details.append(f"{pid} {ppid} {user} {etime} {comm}")
    return {"commands": "\n".join(commands), "args": "\n".join(args), "details": "\n".join(details),
            "ttys": ttys, "links": links}


def verify_runs():
    """Verify runs going on now, from the verify tool's Docker labels: [(commit, feature, seconds)]."""
    if not VERIFY_LABEL:
        return []
    try:
        out = subprocess.run(["docker", "ps", "--filter", f"label={VERIFY_LABEL}.run", "--format",
                              f'{{{{.Label "{VERIFY_LABEL}.run"}}}}|{{{{.Label "{VERIFY_LABEL}.commit"}}}}'],
                             capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.TimeoutExpired):
        return []
    now = datetime.now(timezone.utc)
    runs = {}
    for line in out.splitlines():
        run, _, commit = line.partition("|")
        m = re.match(r"(.+)-[0-9a-f]{7}-(\d{8}T\d{6}Z)-", run)
        if m and commit:
            started = datetime.strptime(m.group(2), "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
            runs[run] = (commit, m.group(1), int((now - started).total_seconds()))
    return list(runs.values())


def agent_model(profile, worktree):
    """The model the agent's open Hermes session last called (a fallback shows here too), with its provider."""
    db = os.path.join(HERMES, "profiles", profile, "state.db")
    if not os.path.exists(db):
        return None
    try:
        with closing(open_db(db)) as con:
            session = con.execute("SELECT id, model, billing_provider FROM sessions WHERE cwd = ? AND ended_at IS NULL "
                                  "ORDER BY started_at DESC LIMIT 1", (worktree,)).fetchone()
            return session_model(con, session)
    except sqlite3.Error:
        return None


def session_model(con, session):
    """The model and provider a session last called, from its `(id, model, billing_provider)` row."""
    if not session:
        return None
    used = con.execute("SELECT model, billing_provider FROM session_model_usage WHERE session_id = ? AND task = '' "
                       "ORDER BY last_seen DESC LIMIT 1", (session[0],)).fetchone()
    model, provider = used or session[1:]
    return {"model": model, "provider": provider}


def waiting_model(profile, since):
    """The model the waiting crew's open session is on, and why. Only a session that began with this card counts,
    so one a crash left open is never read as the one running now."""
    if not profile or not isinstance(since, (int, float)):
        return {}
    home = os.path.join(HERMES, "profiles", profile)
    db = os.path.join(home, "state.db")
    if not os.path.exists(db):
        return {}
    try:
        with closing(open_db(db)) as con:
            used = session_model(con, con.execute(
                "SELECT id, model, billing_provider FROM sessions WHERE ended_at IS NULL AND started_at >= ? "
                "ORDER BY started_at DESC LIMIT 1", (since,)).fetchone())
    except sqlite3.Error:
        return {}
    out = {k: v for k, v in (used or {}).items() if isinstance(v, str) and v}
    default = profile_model(os.path.join(home, "config.yaml"))[0]
    if out.get("model") and default:
        out["modelReason"] = ("profile default" if same_model(default, out["model"])
                              else f"it switched from its default, {default}; this agent keeps no log of why")
    return out


def listen_ports():
    """Every TCP port a process of this machine listens on now, as pid -> [ports]. `ss` on Linux, `lsof` elsewhere (a
    Mac has no ss); {} when the machine has neither. One read-only call for the whole machine."""
    if platform.system() == "Linux":
        ss = read_command(["ss", "-ltnpH"])
        ports = {}
        for line in (ss or "").splitlines():
            fields, owner = line.split(), re.search(r"pid=(\d+)", line)
            port = fields[3].rsplit(":", 1)[-1] if len(fields) > 3 else ""
            if owner and port.isdigit():
                ports.setdefault(owner.group(1), []).append(int(port))
        return ports
    lsof = read_command([LSOF, "-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"])
    ports, pid = {}, None
    for line in (lsof or "").splitlines():
        if re.match(r"p\d+$", line):
            pid = line[1:]
            continue
        port = line[1:].rsplit(":", 1)[-1] if line.startswith("n") else ""
        if pid and port.isdigit():
            ports.setdefault(pid, []).append(int(port))
    return ports


SSHD_CONFIG = "/etc/ssh/sshd_config"
IP = next((p for p in ("/usr/sbin/ip", "/sbin/ip", "/usr/bin/ip", "/bin/ip") if os.path.exists(p)), "ip")
IFCONFIG = next((p for p in ("/sbin/ifconfig", "/usr/sbin/ifconfig") if os.path.exists(p)), "ifconfig")


def interface_addresses():
    """(interface, ip_interface) for each address on this machine: `ip -o addr show` on Linux, `ifconfig` where
    there is no `ip` (a Mac). [] when neither tool is there."""
    if platform.system() == "Linux":
        return network.parse_ip_addr(read_command([IP, "-o", "addr", "show"]) or "")
    return network.parse_ifconfig(read_command([IFCONFIG]) or "")


def sshd_read():
    """(where the sshd settings were read, their text) on a Linux machine, or None where there is nothing to read:
    a Mac, or a machine with no sshd and no config file. `sshd -T` prints the effective configuration and needs
    root, so a read that fails falls back to the config file itself — read only, nothing changed."""
    if platform.system() != "Linux":
        return None
    for cmd in (["sudo", "-n", "sshd", "-T"], ["sshd", "-T"]):
        text = read_command(cmd)
        if text:
            return ("sshd -T", text)
    text = read_text(SSHD_CONFIG) if os.path.exists(SSHD_CONFIG) else None
    return (SSHD_CONFIG, text) if text else None


SOCKETFILTERFW = "/usr/libexec/ApplicationFirewall/socketfilterfw"


def firewall_read():
    """This machine's firewall, or None when none could be read: ufw on Linux (`sudo -n ufw status verbose`; no ufw
    or no sudo without a password reads None), the application firewall on a Mac (`socketfilterfw`, no password)."""
    if platform.system() == "Darwin":
        state = read_command([SOCKETFILTERFW, "--getglobalstate", "--getblockall", "--getstealthmode",
                              "--getallowsigned"])
        fw, _ = ufw.read_mac(state or "", read_command([SOCKETFILTERFW, "--listapps"]) or "")
        return {"tool": "macOS firewall", **fw} if fw else None
    if platform.system() != "Linux":
        return None
    fw, _ = ufw.read(read_command(["sudo", "-n", "ufw", "status", "verbose"]) or "")
    return {"tool": "ufw", **fw} if fw else None


def tailnet_status_text():
    """`tailscale status --json` output from the first tailscale that answers, or None."""
    for exe in TAILSCALE_BINS:
        text = read_command([exe, "status", "--json"], timeout=5)
        if not text:
            continue
        try:
            json.loads(text)
        except ValueError:
            continue
        return text
    return None


def tailnet_netmap_text():
    """`tailscale debug netmap` output from the first tailscale that answers, or None."""
    for cmd in (["sudo", "-n", "tailscale", "debug", "netmap"],) + tuple(
            [exe, "debug", "netmap"] for exe in TAILSCALE_BINS):
        text = read_command(list(cmd), timeout=8)
        if not text:
            continue
        try:
            json.loads(text)
        except ValueError:
            continue
        return text
    return None


def disk_read():
    """This machine's root filesystem: its used percent from `shutil.disk_usage("/")`, or None when the read fails."""
    try:
        usage = shutil.disk_usage("/")
    except OSError:
        return None
    return {"used_percent": round(usage.used / usage.total * 100, 1)} if usage.total else None


NETTOP = "/usr/bin/nettop" if os.path.exists("/usr/bin/nettop") else "nettop"
NETTOP_FIELDS = "bytes_in,bytes_out"


def network_texts():
    """What each network tool on this machine printed, handed to `network.read` with what `ps` printed."""
    linux = platform.system() == "Linux"
    asked = {
        "ssh": sshd_read,
        "addresses": interface_addresses,
        "firewall": firewall_read,
        "netmap": tailnet_netmap_text,
        "tailnet_status": tailnet_status_text,
    }
    if linux:
        asked["ss_listen"] = lambda: read_command(["sudo", "-n", "ss", "-tulnp"]) or read_command(["ss", "-tulnp"]) or ""
        asked["ss_established"] = lambda: read_command(["ss", "-tnpi"]) or ""
    else:
        asked["lsof_tcp"] = lambda: read_command([LSOF, "-nP", "-iTCP", "-sTCP:LISTEN"]) or ""
        asked["lsof_udp"] = lambda: read_command([LSOF, "-nP", "-iUDP"]) or ""
        asked["lsof_established"] = lambda: read_command([LSOF, "-nP", "-iTCP", "-sTCP:ESTABLISHED"]) or ""
        asked["nettop"] = lambda: read_command([NETTOP, "-P", "-L", "1", "-n", "-J", NETTOP_FIELDS]) or ""
    if platform.system() == "Darwin":
        asked["sw_vers"] = lambda: read_command(["sw_vers"])
    texts = dict(zip(asked, together(*asked.values())))
    ssh = texts.pop("ssh")
    texts.update(ssh_text=ssh[1] if ssh else None, ssh_source=ssh[0] if ssh else None)
    if not linux:
        texts["lsof_listen"] = texts.pop("lsof_tcp") + "\n" + texts.pop("lsof_udp")
    if platform.system() != "Darwin":
        texts["os_release"] = read_text("/etc/os-release") if os.path.exists("/etc/os-release") else None
    return texts


def network_read(texts, table):
    """This machine's Network section (collector#65, collector#66): what it listens on, who can connect to it, what
    it is connected out to, and what its sshd allows. No ss and no lsof is not an error — the section reads empty,
    the way every other read here does without its tool. `texts` is `network_texts()`, `table` `process_table()`."""
    args = table["args"] if platform.system() == "Linux" else None
    value, _ = network.read({**texts, "ps": table["details"], "ps_args": args})
    return value


def child_pids(links):
    """pid -> the pids started under it, from the table's (pid, ppid) links. A leftover often holds no socket itself:
    the server it started listens (a shell runs `bun start`, and the server under that holds the port)."""
    children = {}
    for pid, ppid in links:
        children.setdefault(ppid, []).append(pid)
    return children


def running_agents(table, ports):
    """One row per agent run: a Hermes agent working in a card worktree (<repo>/.worktrees/<build|review>-<card>),
    a running Claude Code or Codex session, with its own folder, card and model, the work script on the cards it says
    it is on now, and the process left behind in a worktree nothing works on. While a verify run is going on for the
    card's commit, the row shows that verify and its own time. `table` is `process_table()`, `ports` `listen_ports()`."""
    out, links = table["commands"], table["links"]
    steps, verifies = work_steps(), verify_runs()
    heads = verify_heads() if verifies else {}
    rows = tools.worktrees(out, steps=steps, verifying={heads[c] for c, _, _ in verifies if c in heads},
                           ports=ports, children=child_pids(links), agent_model=agent_model)[0]
    found = {(row["repo"], row["kind"], row["card"]): row
             for row in tools.steps(rows, steps, int(time.time()), WORK_SCRIPT)[0]}
    for commit, feature, secs in sorted(verifies, key=lambda v: v[2]):
        key = heads.get(commit)
        if not key:
            continue
        row = found.setdefault(key, {"repo": key[0], "kind": key[1], "card": key[2], "type": "script", "name": WORK_SCRIPT})
        row.update(kind="verify", feature=feature, seconds=secs)
    return ([found[k] for k in sorted(found)] + tools.sessions(out, ttys=table["ttys"],
                                                               parents=dict(links),
                                                               cwd_of=process_cwd, facts_of=git_facts)[0])


def verify_heads():
    """HEAD commit of every card worktree -> (repo, build|review, card): what a verify run's own commit is matched
    against, so the row shows the card's verify."""
    heads = {}
    for path in glob.glob(os.path.join(REPOS, "*/.worktrees/*-*")):
        m = re.search(r"/([\w.-]+)/\.worktrees/(build|review)-(\d+)$", path)
        head = (read_command(["git", "-C", path, "rev-parse", "HEAD"]) or "").strip()
        if m and head:
            heads[head] = (m.group(1), m.group(2), int(m.group(3)))
    return heads


def work_steps():
    """The work script's current step per card, from its step files; a file whose process is gone is skipped."""
    if not WORK_STEPS:
        return []
    out = []
    for path in glob.glob(os.path.join(WORK_STEPS, "*.json")):
        try:
            st = json.load(open(path))
            os.kill(int(st["pid"]), 0)
        except (OSError, ValueError, KeyError, TypeError):
            continue
        out.append(st)
    return out


def profile_model(config_path):
    """model.default and model.provider from a Hermes config.yaml, read with a regex (no YAML package)."""
    try:
        text = open(config_path).read()
    except OSError:
        return None, None
    block = re.search(r"^model:\n((?:[ \t]+.*\n?)*)", text, re.M)
    if not block:
        return None, None
    get = lambda key: (re.search(rf"^\s+{key}:\s*(\S+)", block.group(1), re.M) or [None, None])[1]
    return get("default"), get("provider")


def hermes_profiles():
    """Every Hermes agent profile on this machine (and the default one), with its role, model, and last session."""
    if not enabled("hermes"):
        return []
    dirs = [("default", HERMES)] + [(d.rstrip("/").split("/")[-1], d) for d in sorted(glob.glob(os.path.join(HERMES, "profiles/*/")))]
    out = []
    for name, d in dirs:
        if not os.path.exists(os.path.join(d, "config.yaml")):
            continue
        model, provider = profile_model(os.path.join(d, "config.yaml"))
        role = ""
        try:
            first = open(os.path.join(d, "SOUL.md")).read().strip().split("\n")[0]
            role = re.split(r"(?<=[.!])\s", first)[0].removeprefix("You are ").rstrip(".")[:160]
            role = "" if role.startswith("Hermes Agent, built by Nous Research") else role[:1].upper() + role[1:]
        except OSError:
            pass
        last = None
        db = os.path.join(d, "state.db")
        if os.path.exists(db):
            try:
                with closing(open_db(db)) as con:
                    last = con.execute("SELECT MAX(started_at) FROM sessions").fetchone()[0]
            except sqlite3.Error:
                pass
        out.append({"name": name, "model": model, "provider": provider, "role": role, "last_session": last,
                    "fallbacks": tools.profile_fallbacks(os.path.join(d, "config.yaml"))[0]})
    return out


def pull_deploys(path=PULL_DEPLOY_STATE):
    """The deploys pull-deploy made on this machine: its `history` (a week of {app, sha, at}), else each app's last
    deploy from a state file written before the history existed. No file is no deploys (2026-11-11: the Work
    panel's deploys today missed every Kamal app a remote machine deploys)."""
    try:
        with open(path) as f:
            data = json.load(f)
    except (OSError, ValueError):
        return []
    if not isinstance(data, dict):
        return []
    keep = lambda h: isinstance(h, dict) and h.get("app") and h.get("sha") and h.get("at")
    history = data.get("history")
    if isinstance(history, list):
        return [{"app": h["app"], "sha": h["sha"], "at": h["at"]} for h in history if keep(h)]
    return [{"app": app, "sha": a["sha"], "at": a["at"]}
            for app, a in sorted((data.get("apps") or {}).items())
            if isinstance(a, dict) and a.get("how") == "deploy" and keep({"app": app, **a})]


def host_broken(scratch=FOREMAN):
    """Each `host-broken-<repo>` marker in the foreman's scratch dir: the repo and its one line (the failing
    gate step and the base SHA). A marker means this machine cannot pass that repo's base checks, so no card
    of that repo builds here. No marker, no row."""
    out = []
    if not scratch:
        return out
    for path in sorted(glob.glob(os.path.join(scratch, HOST_BROKEN + "*"))):
        if not os.path.isfile(path) or path.endswith(".tmp"):
            continue
        repo = os.path.basename(path)[len(HOST_BROKEN):]
        if not repo:
            continue
        text = (read_text(path, 500) or "").strip()
        log = os.path.join(scratch, f"base-gate-{repo}.log")
        out.append({"repo": repo, "line": foreman_reads.marker_line(text), "error": first_error(log),
                    **failed_tests(log)})
    return out


PYTEST_FAILED = re.compile(r"^(?:FAILED|ERROR) (\S+)")
PYTEST_SUMMARY = re.compile(r"=+ (.*?) in [\d.]+s")
VITEST_FAILED = re.compile(r"^\s*FAIL\s+(.+?)\s*$")
VITEST_SUMMARY = re.compile(r"^\s*Tests\s+(\d+) failed \| (\d+) passed")


def failed_tests(log_path):
    """The failed test names and the pass/fail count from a pytest or vitest base-gate log; {} when it holds none."""
    text = read_text(log_path, 200000) or ""
    failed, summary = [], ""
    for line in text.splitlines():
        m = PYTEST_FAILED.match(line) or VITEST_FAILED.match(line)
        if m and m.group(1) not in failed:
            failed.append(m.group(1))
        s = PYTEST_SUMMARY.search(line)
        if s and "failed" in s.group(1):
            parts = [p.strip() for p in s.group(1).split(",")]
            summary = ", ".join(p for p in parts if p.endswith(("failed", "passed", "error", "errors")) and "subtests" not in p)
        v = VITEST_SUMMARY.match(line)
        if v:
            summary = f"{v.group(1)} failed, {v.group(2)} passed"
    out = {}
    if failed:
        out["failed"] = failed
    if summary:
        out["summary"] = summary
    return out


def foreman_runs(profile, directory=FOREMAN, limit=foreman_reads.RUNS):
    """The newest runs one profile wrote, the read `readers/foreman_runs.py` makes."""
    return foreman_reads.read(profile, directory, limit)[0]


def crew_run_files(start, end, directory=FOREMAN):
    """The log files a run may have written in this window, behind the replay reader.

    `readers/replay.py` holds the window rule, the path check and the order; this hands it the directory and the
    two stamps. A machine with no run directory reads as no Crew history, which the reader answers and the caller
    already prints.
    """
    value, _ = replay.read(start, end, directory)
    return value


def card_runs(directory=FOREMAN, cards=CARD_RUN_CARDS):
    """The newest build or review run of every card this machine has run, and the foreman's own lines about those
    cards. The stale Priority tasks row reads it: a card older than a week keeps its row only while nothing has run
    on it in a day, or its newest run failed, so the page needs when each card last moved and how that run ended.
    No log body is read: the name gives the repo, the card and the role, the log's first line the start, and the
    file's own time the end."""
    if not directory:
        return {"runs": [], "lines": []}
    try:
        found = sorted(((os.path.getmtime(os.path.join(directory, n)), n) for n in os.listdir(directory)), reverse=True)
    except OSError:
        return {"runs": [], "lines": []}
    runs, seen, since = [], set(), {}
    for ended, name in found:
        log = RUN_FILE.match(name)
        if not log:
            continue
        key = (log.group(1), int(log.group(2)))
        if key in seen:
            continue
        try:
            with open(os.path.join(directory, name), errors="replace") as f:
                head = f.readline()
        except OSError:
            continue
        stamp = foreman_reads.RUN_HEAD.match(head)
        started = foreman_reads.at_epoch(stamp.group(1), stamp.group(2)) if stamp else None
        if started is None:
            continue
        seen.add(key)
        since[key] = started
        runs.append({"file": name, "started": started, "ended": int(ended)})
        if len(runs) >= cards:
            break
    return {"runs": runs, "lines": foreman_reads.foreman_lines(directory, runs, since=since)}


STUCK_REVIEWS = "stuck-reviews.json"



def stuck_reviews(scratch=FOREMAN):
    """The cards the foreman released from a stale `agent-reviewing` claim that still wait in code-review, each
    with the time of that first release, from `stuck-reviews.json` in its scratch dir. No file, or a file that
    does not parse, is no rows."""
    if not scratch:
        return []
    try:
        rows = json.loads(read_text(os.path.join(scratch, STUCK_REVIEWS), 200_000) or "[]")
    except ValueError:
        return []
    keep = ("repo", "number", "title", "released_at")
    return [{k: r.get(k) for k in keep} for r in rows if isinstance(r, dict) and r.get("repo") and r.get("number")]


def label_failures(folder=LABEL_FAILURES):
    """The card labels a job on this machine could not save, and the cards whose check failed, one file each: the
    card, the label, `add`, `remove` or `check`, the error and its time. A file that does not parse, or lacks one of those, is no row."""
    out = []
    for path in sorted(glob.glob(os.path.join(folder, "*.json"))):
        try:
            row = json.loads(read_text(path, 20_000) or "null")
        except ValueError:
            continue
        if not isinstance(row, dict) or row.get("action") not in ("add", "remove", "check"):
            continue
        if not all(isinstance(row.get(k), str) and row[k] for k in ("repo", "label", "error")):
            continue
        if not all(isinstance(row.get(k), int) for k in ("number", "at")):
            continue
        keep = ("repo", "number", "label", "action", "error", "at")
        out.append({**{k: row[k] for k in keep}, "file": os.path.basename(path)})
    return out


def parts_count(parts):
    """How far the gate check running now is: its parts `done` of `total` from the step file (collector#567), or
    None when the file carries no count or a count that cannot be drawn (not whole numbers, out of range)."""
    if not isinstance(parts, dict):
        return None
    done, total = parts.get("done"), parts.get("total")
    if not (isinstance(done, int) and isinstance(total, int)) or isinstance(done, bool) or isinstance(total, bool):
        return None
    if total < 1 or not 0 <= done <= total:
        return None
    return {"done": done, "total": total}


FALLBACK_SWITCH = re.compile(r"^(?:\u26a0\ufe0f?\s*)?(?:Primary|Model fallback)\b[^—–]*?\s[—–-]\s*switching to fallback"
                             r"(?:\s*:\s*(?:[^\s/:]+\s*/\s*)?([^\s,;]+))?", re.I)
SWITCH_CAUSES = (
    (re.compile(r"auth failed|login refused", re.I), "login"),
    (re.compile(r"credits? (?:are )?exhausted|out of credits|purchase credits", re.I), "credits"),
    (re.compile(r"rate[- ]limit", re.I), "rate"),
    (re.compile(r"quota exhausted", re.I), "limit"),
)
SWITCH_SAID = re.compile(r"^Model fallback: .*? failed \(([^)]+)\)")
SAID_CAUSES = {"auth": "login", "auth permanent": "login", "billing": "credits", "rate limit": "rate",
               "upstream rate limit": "rate"}
PROVIDER_SAID = re.compile(r"^(?:Provider said:\s*)?(HTTP \d{3}:\s*\S.+)$")
FALLBACK_ATTEMPTS = re.compile(r"rate[- ]limited every one of \d+ attempts", re.I)
CREDIT_WORDS = re.compile(r"purchase credits|requires available credits|balance is too low|"
                          r"credits? (?:are )?exhausted|token plan", re.I)
RUN_LOG_READ = 400_000
RUN_LOG_READ_TAIL = 100_000
DETAIL_MAX = 200


def fallback_cause(text):
    """The cause a provider's own error line names, as one of the words Collector shows: `weekly` or `daily`
    for a usage limit, `limit` for one that names no window, `rate`, `credits`, else `error` — the line itself."""
    if CREDIT_WORDS.search(text):
        return "credits"
    if re.search(r"usage limit", text, re.I):
        if re.search(r"weekly|7-day", text, re.I):
            return "weekly"
        if re.search(r"5-hour|daily", text, re.I):
            return "daily"
        return "limit"
    return "rate" if re.search(r"rate[- ]limit", text, re.I) else "error"


def switch_cause(line):
    """The cause a switch line's own phrase names ("Primary auth failed", "Primary provider quota exhausted"),
    or None for a phrase Collector cannot place."""
    return next((cause for pattern, cause in SWITCH_CAUSES if pattern.search(line)), None)


def failure_words(line):
    """The cause one line of a run log names for the model that just failed, with the provider's own words when
    the line holds them: `(cause, detail)`, or `(None, None)` for a line that names no failure. A provider line
    longer than a tooltip needs is cut at `DETAIL_MAX`, the way `first_error` cuts its own."""
    said = PROVIDER_SAID.match(line)
    if said:
        detail = said.group(1).strip()[:DETAIL_MAX]
        cause = fallback_cause(detail)
        return cause, detail if cause == "error" else None
    if FALLBACK_ATTEMPTS.search(line):
        return "rate", None
    return None, None


def fallback_steps(lines, default, model, start=None):
    """The model switches one run's log records, oldest first, each as `{from, to, cause, at, detail}`: the first
    leaves the profile's default, each later one leaves the model before it, and the run's own model ends the
    chain when no switch line names it. `at` is the time the run started, on the switch the log writes at its
    start. A switch line states its own cause; a quota line leaves it open (`limit`) for the provider's next
    line to name."""
    steps, pending, open_cause = [], None, False
    for index, raw in enumerate(lines):
        line = raw.strip()
        if not line:
            continue
        switch = FALLBACK_SWITCH.match(line)
        if switch:
            said = SWITCH_SAID.match(line)
            if said and not pending:
                cause = SAID_CAUSES.get(said.group(1), "error")
                detail = said.group(1) if cause == "error" else None
            elif said:
                cause, detail = pending
            else:
                cause, detail = switch_cause(line) or (pending[0] if pending else "limit"), None
            steps.append({"from": steps[-1]["to"] if steps else default,
                          "to": (switch.group(1) or "").strip() or model, "cause": cause,
                          **({"detail": detail} if detail else {})})
            if len(steps) == 1 and start and index < 5:
                steps[0]["at"] = start
            pending, open_cause = None, cause == "limit"
            continue
        cause, detail = failure_words(line)
        if not cause:
            continue
        if open_cause and steps:
            steps[-1]["cause"] = cause
            if detail:
                steps[-1]["detail"] = detail
            open_cause = False
        else:
            pending = (cause, detail)
    if model and default and model != default and pending and (not steps or steps[-1]["to"] != model):
        cause, detail = pending
        step = {"from": steps[-1]["to"] if steps else default, "to": model, "cause": cause}
        if detail:
            step["detail"] = detail
        steps.append(step)
    return steps


def log_start(path, size):
    """The first bytes of a log file: what a run writes when it starts, where its model switch sits."""
    try:
        with open(path, errors="replace") as f:
            return f.read(size)
    except OSError:
        return ""


def log_names(directory):
    """The names in a directory of logs, and none when the machine keeps no such directory."""
    try:
        return os.listdir(directory)
    except OSError:
        return []


def run_log(directory, repo, card, role):
    """The newest log this machine's foreman wrote for a run, the way the run's report reads it, and the time the
    run started, from the log's first line: `(path, start)`, and `(None, None)` when there is no log."""
    newest, stamp = None, 0
    for name in log_names(directory):
        log = RUN_FILE.match(name)
        if not log or name.split("-", 1)[0] != role or (log.group(1), log.group(2)) != (repo, str(card)):
            continue
        path = os.path.join(directory, name)
        try:
            mtime = os.path.getmtime(path)
        except OSError:
            continue
        if mtime > stamp:
            newest, stamp = path, mtime
    if not newest:
        return None, None
    first = (log_start(newest, 4096).splitlines() or [""])[0]
    head = foreman_reads.RUN_HEAD.match(first)
    return newest, (foreman_reads.at_epoch(head.group(1), head.group(2)) if head else None)


def run_log_lines(path):
    """The lines of a run log that name a model switch: its start, where the first switch sits, and its end, where
    a switch in the middle of a long run sits. A run's log is small enough to read whole, and the two ends are
    what a log too big for that keeps."""
    head = log_start(path, RUN_LOG_READ)
    try:
        bigger = os.path.getsize(path) > RUN_LOG_READ
    except OSError:
        bigger = False
    return head.splitlines() + (tools.tail_text(path, RUN_LOG_READ_TAIL).splitlines() if bigger else [])


def model_fallback(directory, repo, card, role, default, model):
    """Why a run is on a model other than its profile's default, from the log that run wrote: the switches, each
    with its cause, and the log's own path for a reader who wants the rest."""
    path, start = run_log(directory, repo, card, role)
    steps = fallback_steps(run_log_lines(path), default, model, start) if path else []
    return {"default": default, "log": path, "steps": steps}


def same_model(a, b):
    return a.split("/")[-1] == b.split("/")[-1]


def slot_run(step, running, now, directory=FOREMAN, role="build"):
    """The slot's card from the foreman step its holder writes, and the profile and time of that card's run."""
    rows = [r for r in running if (r.get("repo"), r.get("card")) == (step["repo"], step["card"])
            and r.get("type") in ("agent", "script") and r.get("kind") not in tools.crew_kinds()[0]]
    r = next((r for r in rows if r["type"] == "agent"), rows[0] if rows else None)
    seconds = r.get("seconds") if r else max(0, now - int(step.get("since") or now))
    agent = r if r and r["type"] == "agent" else None
    out = {"repo": step["repo"], "card": step["card"], "step": step.get("step") or None,
           "profile": agent.get("name") if agent else None, "seconds": seconds}
    for field in ("model", "provider"):
        if agent and isinstance(agent.get(field), str) and agent[field]:
            out[field] = agent[field]
    if r and isinstance(r.get("wait"), dict):
        out["wait"] = r["wait"]
    chosen = step["model"] if isinstance(step.get("model"), str) else None
    left = bool(chosen and out.get("model") and not same_model(chosen, out["model"]))
    if isinstance(step.get("modelReason"), str) and step["modelReason"] and not left:
        out["modelReason"] = step["modelReason"]
    elif agent and out.get("model"):
        default = chosen or profile_model(
            os.path.join(HERMES, "profiles", agent.get("name") or "", "config.yaml"))[0]
        if default and same_model(default, out["model"]):
            out["modelReason"] = "profile default"
        elif default:
            out["modelFallback"] = model_fallback(directory, step["repo"], step["card"], role, default, out["model"])
    return out


def gate_progress(step):
    """The gate a step file describes: the checks, the one running now, its groups and its parts count."""
    out = {}
    checks = step.get("checks")
    if isinstance(checks, list) and all(isinstance(c, str) for c in checks) and checks:
        out["checks"] = checks
        if isinstance(step.get("at"), int):
            out["at"] = step["at"]
    if isinstance(step.get("doing"), str) and step["doing"]:
        out["doing"] = step["doing"]
    groups = step.get("groups")
    if isinstance(groups, dict) and all(isinstance(v, list) and all(isinstance(c, str) for c in v)
                                        for v in groups.values()):
        out["groups"] = groups
    also = step.get("also")
    if isinstance(also, list) and all(isinstance(c, str) for c in also) and also:
        out["also"] = also
    parts = parts_count(step.get("parts"))
    if parts:
        out["parts"] = parts
    return out


def alive(pid):
    try:
        os.kill(int(pid), 0)
        return True
    except (OSError, ValueError, TypeError, OverflowError):
        return False


def capacity_stints(scratch):
    """The foreman's live stints from `capacity.json`, the slot table agent-stack#1179 moved them to, each
    {pid, role, repo, card}; None when the file is missing or holds no list, so an older foreman's `slots.json`
    still answers. A stint marked done holds no slot while its verify gate runs (agent-stack#1028)."""
    try:
        with open(os.path.join(scratch, "capacity.json")) as f:
            data = json.load(f)
    except (OSError, ValueError):
        return None
    slots = data.get("slots") if isinstance(data, dict) else None
    if not isinstance(slots, list):
        return None
    rows = []
    for stint in slots:
        if not isinstance(stint, dict) or stint.get("done") is True:
            continue
        pid = stint.get("pid")
        if not isinstance(pid, int) or isinstance(pid, bool):
            continue
        role, repo, card = stint.get("role") or stint.get("kind"), stint.get("repo"), stint.get("number")
        if role not in ("build", "review") or not isinstance(repo, str) or not repo:
            continue
        if not isinstance(card, int) or isinstance(card, bool):
            continue
        if not alive(pid):
            continue
        rows.append({"pid": pid, "role": role, "repo": repo, "card": card})
    return rows


def slot_stints(scratch):
    """The foreman's live build and review stints, each {pid, role, repo, card}: from the foreman's `capacity.json`
    slot table when it has one, otherwise from the `slots.json` stint table an older foreman still writes. A build
    stint whose builder is done holds no slot while its verify gate runs (agent-stack#1028)."""
    live = capacity_stints(scratch)
    if live is not None:
        return live
    try:
        with open(os.path.join(scratch, "slots.json")) as f:
            data = json.load(f)
    except (OSError, ValueError):
        return []
    stints = data.get("stints") if isinstance(data, dict) else None
    if not isinstance(stints, dict):
        return []
    rows = []
    for pid_text, stint in stints.items():
        try:
            pid = int(pid_text)
        except (TypeError, ValueError):
            continue
        if not isinstance(stint, dict) or not alive(pid):
            continue
        role, repo, card = stint.get("role"), stint.get("repo"), stint.get("number")
        if role not in ("build", "review") or not isinstance(repo, str) or not repo:
            continue
        if not isinstance(card, int) or isinstance(card, bool):
            continue
        if role == "build" and os.path.exists(os.path.join(scratch, f"builder-done-{pid}")):
            continue
        rows.append({"pid": pid, "role": role, "repo": repo, "card": card})
    return rows


def gate_rows(scratch, steps, now):
    """The verify gates running or waiting for a gate slot on this machine, from `gate-running/` and
    `gate-queue/`: each with the card, the time since it took its place, and the gate's step file when it has one."""
    rows = []
    for folder, waiting in (("gate-running", False), ("gate-queue", True)):
        directory = os.path.join(scratch, folder)
        try:
            names = sorted(os.listdir(directory))
        except OSError:
            continue
        for name in names:
            if not name.endswith(".json"):
                continue
            try:
                with open(os.path.join(directory, name)) as f:
                    gate = json.load(f)
            except (OSError, ValueError):
                continue
            if not isinstance(gate, dict):
                continue
            try:
                pid = int(str(gate.get("owner") or "").split("-", 1)[0])
            except ValueError:
                continue
            repo, card, since = gate.get("repo"), gate.get("number"), gate.get("since")
            if not alive(pid) or not isinstance(repo, str) or not repo:
                continue
            if not isinstance(card, int) or isinstance(card, bool):
                continue
            row = {"repo": repo, "card": card,
                   "seconds": max(0, int(now - since)) if isinstance(since, (int, float)) else 0}
            if waiting:
                row["waitingForGate"] = True
            step = next((st for st in steps if st.get("pid") == pid and st.get("repo") == repo
                         and st.get("card") == card), None)
            if step:
                row.update(gate_progress(step))
            rows.append(row)
    return rows


def gh_pause(path=GH_BACKOFF, now=None):
    now = time.time() if now is None else now
    try:
        with open(path) as f:
            state = json.load(f)
    except (OSError, ValueError):
        return []
    if not isinstance(state, dict):
        return []
    out = []
    for kind, block in sorted(state.items()):
        until = block.get("until") if isinstance(block, dict) else None
        if isinstance(until, (int, float)) and until > now:
            why = block.get("why") if isinstance(block.get("why"), str) else None
            out.append({"kind": kind, "why": why, "until": int(until)})
    return out


def waiting_step(path=WAITING_STEP):
    """The waiting crew's card session now: the step file its job writes while it works through the cards needing
    triage, in the profile config.json names as the waiting one, read as the foreman's own `doing`, `checks`, `at` —
    the card it checks now, the batch, and the card's place in it, with the model its session is on. A file a run left behind, whose process is gone,
    is no session. No profile, no file, no session."""
    if not path:
        return None
    try:
        with open(path) as f:
            step = json.load(f)
        os.kill(int(step["pid"]), 0)
    except (OSError, OverflowError, ValueError, KeyError, TypeError):
        return None
    checks = step.get("checks")
    if not isinstance(step.get("doing"), str) or not step["doing"] or not isinstance(checks, list) or not checks:
        return None
    out = {k: step[k] for k in ("repo", "card", "step", "doing", "checks", "at", "since", "stepSince") if k in step}
    return {**out, **waiting_model(WAITING_PROFILE, step.get("stepSince"))}


def crew_read(running, steps=(), scratch=FOREMAN, pause_file=PAUSE_FILE, gh_file=GH_BACKOFF,
              waiting_file=WAITING_STEP):
    """The foreman's positions on this machine: each build and review slot free or held, from the foreman's stint
    table in `capacity.json` (`slots.json` on a foreman older than agent-stack#1179), and whether
    `~/.hermes/runs-paused` stops the ticks. A build stint whose builder is
    done holds no slot while its verify gate runs; the gate is its own `gates` row, from `gate-running/` and
    `gate-queue/` with the gate's step file. `waiting` carries the waiting crew's own step file while its run is
    live. No foreman folder, no crew: null."""
    if not scratch or not os.path.isdir(scratch):
        return None
    now = int(time.time())
    stints = slot_stints(scratch)
    assigned = {}
    builds = [s for s in stints if s["role"] == "build"]
    reviews = [s for s in stints if s["role"] == "review"]
    build_slots = [slot for slot, role in tools.CREW_SLOTS if role == "build"]
    for slot, stint in zip(build_slots, builds):
        assigned[slot] = stint
    review_slot = next((slot for slot, role in tools.CREW_SLOTS if role == "review"), None)
    if review_slot and reviews:
        assigned[review_slot] = reviews[0]
    slots = []
    for slot, role in tools.CREW_SLOTS:
        stint = assigned.get(slot)
        if not stint:
            slots.append({"slot": slot, "role": role, "state": "free"})
            continue
        row = {"slot": slot, "role": role, "state": "held"}
        step = next((st for st in steps if st.get("pid") == stint["pid"] and st.get("repo") == stint["repo"]
                     and st.get("card") == stint["card"]), None)
        if step:
            row.update(slot_run(step, running, now, directory=scratch, role=role))
        else:
            row.update({"repo": stint["repo"], "card": stint["card"]})
        slots.append(row)
    out = {"paused": os.path.exists(pause_file), "slots": slots, "gh": gh_pause(gh_file),
           "waiting_profile": WAITING_PROFILE}
    gates = gate_rows(scratch, steps, now)
    if gates:
        out["gates"] = gates
    said = foreman_said(os.path.join(scratch, "foreman.log"))
    if said:
        now = foreman_now(os.path.join(scratch, "foreman-now.json"))
        beat = foreman_beat(scratch)
        out["foreman"] = {**said, **({"now": now} if now else {}), **({"beat": beat} if beat else {})}
    waiting = waiting_step(waiting_file)
    if waiting:
        out["waiting"] = waiting
    return out


FOREMAN_BEAT_STALE_S = 150
FOREMAN_NOISE = re.compile(r"^(===|Traceback|\s|\S+Error\b|\d{8}-\d{6} a foreman already runs|herdr unavailable|cannot (register|install|add) )")
GATE_RUN_LINE = re.compile(r"^gate ([\w.-]+)#(\d+): ")
GATE_START_LINE = re.compile(r"^gate ([\w.-]+)#(\d+): checks in ")


def foreman_now(path):
    """What the foreman says it is doing this second, from the heartbeat its pass writes. None when the file is
    missing or older than two passes, so a dead foreman never reads as working."""
    try:
        beat = json.load(open(path))
    except (OSError, ValueError):
        return None
    doing, at = beat.get("doing"), beat.get("at")
    if not isinstance(doing, str) or not isinstance(at, (int, float)):
        return None
    return doing if time.time() - at < FOREMAN_BEAT_STALE_S else None


def foreman_beat(scratch):
    """When the foreman last finished a pass: the newest time of the two files every pass rewrites, about once a
    minute, with or without a card to start. None on a foreman that writes neither."""
    times = []
    for name in ("split-asks.json", "stuck-reviews.json"):
        try:
            times.append(int(os.path.getmtime(os.path.join(scratch, name))))
        except OSError:
            pass
    return max(times, default=None)


def foreman_said(log_path):
    """The long-running foreman's newest line of foreman.log, which says what its last pass did, and the time the
    log was last written, which says the foreman is still alive. The tick header, a traceback and a second copy that
    woke it say nothing about the work. A gate's own check lines belong to the gate row, not the foreman: the one
    that starts it reads `starting the gate on <repo>#<n>`, and the rest are skipped. None when there is no log."""
    try:
        at = int(os.path.getmtime(log_path))
    except OSError:
        return None
    newest = True
    for line in reversed(tools.tail_text(log_path, 8192).splitlines()):
        text = line.strip()
        if not text or FOREMAN_NOISE.match(line) or line.rstrip().endswith("; left alone"):
            continue
        started = GATE_START_LINE.match(text)
        if newest and started:
            return {"doing": f"starting the gate on {started.group(1)}#{started.group(2)}", "at": at}
        newest = False
        if GATE_RUN_LINE.match(text):
            continue
        return {"doing": text[:200], "at": at}
    return {"doing": "", "at": at}


def first_error(log_path):
    """The first line of the foreman's base-gate log (beside the marker) that names an error, so the row says what
    failed and not only which step (2026-11-11: "It's not a great error"). "" when there is no log."""
    text = read_text(log_path, 20000) or ""
    for raw in text.splitlines():
        line = raw.lstrip("# ").strip()
        if re.search(r"\b(Error|FAIL|failed|not ok|Cannot|No such)\b", line) and not line.startswith(("at ", "throw")):
            return line[:200]
    return ""


TAILSCALE_BINS = ("tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale")


def tailscale_state():
    """This machine's tailnet state from `tailscale status --json` ("Running", "Stopped", "NeedsLogin", ...), or
    None with no tailscale here. The exit code is not read: `status` exits 1 while the tailnet is stopped."""
    for exe in TAILSCALE_BINS:
        try:
            done = subprocess.run([exe, "status", "--json"], capture_output=True, text=True, timeout=5)
        except (OSError, subprocess.TimeoutExpired):
            continue
        try:
            return json.loads(done.stdout).get("BackendState") or None
        except ValueError:
            return "Stopped" if "stopped" in (done.stdout + done.stderr).lower() else None
    return None


def tailnet_reasons(jobs, state):
    """A failed ssh job's reason when this machine's tailnet is down: the job cannot reach its host, and the
    exit code alone (ssh's 255) does not say why (a signal-tunnel on the machine, 2026-11-02)."""
    if not state or state == "Running":
        return jobs
    for j in jobs:
        if j.get("ssh_host") and j.get("last_status") not in (None, "ok") and not j.get("last_error"):
            j["last_error"] = f"Tailscale is {state.lower()} here, so ssh cannot reach {j['ssh_host']}"
    return jobs


HERMES_GATEWAY_LABEL = "ai.hermes.gateway"
HERMES_RUNTIME_JOB = ".hermes.runtime."
HERMES_RUNTIME_GATEWAY = re.compile(r"-m hermes_cli\.main(?: --profile default)? gateway run\b")
GATEWAY_TICKER = ".hermes/cron/ticker_last_success"
GATEWAY_TICKER_STALE = 600


def launchctl_pid(label):
    """The PID launchd reports for a loaded job, "" when it is loaded but nothing runs, or None when launchd does not
    know the label at all (`launchctl list <label>` exits 113: `Could not find service`). The command prints the
    job's own dictionary, one `"PID" = 1064;` line among others."""
    try:
        done = subprocess.run(["launchctl", "list", label], capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if done.returncode != 0:
        return None
    for line in done.stdout.splitlines():
        key, _, value = line.partition("=")
        if key.strip().strip('"') == "PID":
            found = value.strip().strip(";").strip('"')
            return "" if found in ("", "0", "-") else found
    return ""


def runtime_gateway_pid(read=read_command):
    """The PID of the gateway the Hermes desktop app runs, "" when launchd has that job and nothing runs, or None with
    no such job. The app names its jobs `<vendor>.hermes.runtime.<id>`, so the id is not known ahead, and the
    job's own command says whether it is the default profile's gateway."""
    found = None
    for line in (read(["launchctl", "list"]) or "").splitlines():
        pid, _, label = line.partition("\t")
        label = label.rpartition("\t")[2].strip()
        if HERMES_RUNTIME_JOB not in label:
            continue
        job = read(["launchctl", "print", f"gui/{os.getuid()}/{label}"]) or ""
        if not HERMES_RUNTIME_GATEWAY.search(job):
            continue
        if pid.strip().isdigit():
            return pid.strip()
        found = ""
    return found


def ticker_age(now, path):
    """How long ago the Hermes cron ticker last succeeded, from the epoch second the file holds (so the age needs no
    file mtime), or None with no such file — a machine whose Hermes keeps no ticker — or a file that holds no
    number. A ticker file that was never written is not a stale one, so it reads as no age either."""
    try:
        return max(0, int(now.timestamp() - float(open(path).read().strip())))
    except (OSError, ValueError):
        return None


def process_uptime(pid, ps=read_command):
    """How long a process has run, in seconds, from `ps -o etime= -p <pid>`, or None with no PID or when `ps` cannot
    read it (the process is gone, or there is no `ps`)."""
    if not pid:
        return None
    try:
        return tools.seconds(ps(["ps", "-o", "etime=", "-p", pid]) or "")
    except ValueError:
        return None


def hermes_gateway(now, home=HOME, pid=launchctl_pid, ps=read_command, runtime=runtime_gateway_pid):
    """This machine's Hermes gateway: whether launchd runs `ai.hermes.gateway` or the Hermes desktop app's own job for
    it, how long its process has been up, and how long ago its cron ticker last succeeded. None on a machine with
    neither job — no plist, and launchd does not know the label — which is a machine
    without Hermes, and the page draws no row for it. A job loaded with no PID is installed and not running, which is
    the row that matters. `now` is the snapshot's time, as every reader here takes it."""
    if not enabled("hermes"):
        return None
    running = pid(HERMES_GATEWAY_LABEL)
    if not running:
        desktop = runtime()
        running = running if desktop is None else desktop
    plist = os.path.join(home, "Library/LaunchAgents", HERMES_GATEWAY_LABEL + ".plist")
    if running is None and not os.path.exists(plist):
        return None
    return {
        "installed": True,
        "running": bool(running),
        "pid": running or None,
        "ticker_age_s": ticker_age(now, os.path.join(home, GATEWAY_TICKER)),
        "ticker_stale_s": GATEWAY_TICKER_STALE,
        "uptime_s": process_uptime(running, ps),
    }


def briefs_read(directory=briefs.BRIEFS_DIR, head=briefs.BRIEF_HEAD):
    """One row per brief in the folder, the read `readers/briefs.py` makes."""
    return briefs.read(directory, head)[0]


def brief_file(name, directory=briefs.BRIEFS_DIR, limit=briefs.BRIEF_MAX_BODY):
    """One brief read whole, the read `readers/briefs.py` makes."""
    return briefs.read_one(name, directory, limit)[0]


def brief_image(name, index, directory=briefs.BRIEFS_DIR, limit=briefs.BRIEF_MAX_IMAGE):
    """One inline image of a brief, the read `readers/briefs.py` makes."""
    return briefs.image_at(name, directory, index, limit)[0]


ARCH_REVIEWS_DIR = os.path.join(HERMES, "arch-reviews")


def arch_review(repo, day, directory=ARCH_REVIEWS_DIR, limit=arch_reports.MAX):
    """One week's architecture report of one repo, `<directory>/<repo>/<day>.html`, read whole (collector#566).

    `readers/arch_review.py` holds the guard that a name is a plain repo name and a real day — so `..`, a path or a
    backslash never builds one — and the open that never follows a link, so this only names the folder.
    """
    value, _ = arch_reports.read(repo, day, directory, limit)
    return value


WATCH = CONFIG.get("watch") or []


def launchd_job(label):
    """`launchctl list <label>`: (whether launchd knows the label, its output). launchd exits 113 for a label it
    does not know, and prints the job's own dictionary — a `"PID"` line and a `"LastExitStatus"` line among
    others — for one it does."""
    try:
        done = subprocess.run(["launchctl", "list", label], capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        return (False, "")
    return (done.returncode == 0, done.stdout)


def watch_rows(now, table):
    """One row per watched agent (collector#54), from the entries config.json gave this machine: `readers/watch.py`
    reads them, from `process_table()` and `launchctl list <label>` for each launchd entry."""
    return watch_reader.read(WATCH, now, ps_out=table["commands"], jobs=launchd_job, self_pid=os.getpid(),
                             home=HOME, ok_exits=OK_EXITS)[0]


NOTICES = os.path.join(".hermes", "notices")
NOTICE_TAIL = 64 * 1024


def notices_rows(now, home=HOME, keep_s=notices.KEEP_S):
    """One row per notice line under `<home>/.hermes/notices/*.jsonl` (collector#82), oldest first.

    This finds the files and hands `readers/notices.py` each one's text; the reader keeps a bad line, an old line
    and a resolved line out of the rows, so one bad line cannot take a machine's whole read down.
    """
    texts = [tools.tail_text(path, NOTICE_TAIL)
             for path in sorted(glob.glob(os.path.join(home, NOTICES, "*.jsonl")))]
    value, _ = notices.read(texts, now, keep_s)
    return value


INBOX = os.path.join(".hermes", "inbox")
INBOX_TAIL = 512 * 1024
OWNER = (os.environ.get("COLLECTOR_OWNER") or inbox.OWNER).strip().lower() or inbox.OWNER


def inbox_rows(home=HOME, tail=INBOX_TAIL):
    """One row per message line under `<home>/.hermes/inbox/*.jsonl` (collector#250), oldest first.

    Every message Hermes or a job sends the owner on Signal is one line here, and the page shows one row per line
    until it is Handled. This finds the files and hands `readers/inbox.py` each one's text with the name this
    machine's owner reads as; the reader keeps a bad line out of the rows and gives a line with no id the same
    digest every read.
    """
    texts = [tools.tail_text(path, tail)
             for path in sorted(glob.glob(os.path.join(home, INBOX, "*.jsonl")))]
    value, _ = inbox.read(texts, OWNER)
    return value


def process_reads(now):
    """The parts of a snapshot that read the machine's processes, which all share one `process_table()`."""
    table, ports, texts = together(process_table, listen_ports, network_texts)
    return running_agents(table, ports), network_read(texts, table), watch_rows(now, table)


def snapshot(now):
    """This machine's whole snapshot. Its parts wait on different programs and files, so they are read at once."""
    (running, networks, watched), tailnet, hermes_rows, scheduled, timers, containers, gateway, profiles = together(
        lambda: process_reads(now),
        tailscale_state,
        lambda: hermes_jobs(now),
        lambda: scheduled_jobs(now),
        lambda: systemd_jobs(now),
        lambda: docker_jobs(now),
        lambda: hermes_gateway(now),
        lambda: hermes_profiles())
    return {
        "host": socket.gethostname(),
        "tz": time.strftime("%Z"),
        "now": now.isoformat(),
        "jobs": tailnet_reasons(hermes_rows + scheduled + timers + containers, tailnet),
        "tailscale": tailnet,
        "hermes_gateway": gateway,
        "briefs": briefs_read(),
        "network": networks,
        "watch": watched,
        "notices": notices_rows(now),
        "inbox": inbox_rows(),
        "running": running,
        "crew": crew_read(running, work_steps()),
        "host_broken": host_broken(),
        "stuck_reviews": stuck_reviews(),
        "label_failures": label_failures(),
        "pull_deploys": pull_deploys(),
        "profiles": profiles,
        "disk": disk_read(),
    }


def main():
    if len(sys.argv) > 2 and sys.argv[2] == "brief":
        print(json.dumps(brief_file(sys.argv[3] if len(sys.argv) > 3 else "")))
        return
    if len(sys.argv) > 4 and sys.argv[2] == "brief-image":
        print(json.dumps(brief_image(sys.argv[3], int(float(sys.argv[4])))))
        return
    if len(sys.argv) > 4 and sys.argv[2] == "arch-review":
        print(json.dumps(arch_review(sys.argv[3], sys.argv[4])))
        return
    if len(sys.argv) > 4 and sys.argv[2] == "crew-runs":
        print(json.dumps(crew_run_files(int(float(sys.argv[3])), int(float(sys.argv[4])))))
        return
    if len(sys.argv) > 2 and sys.argv[2] == "card-runs":
        print(json.dumps(card_runs()))
        return
    if len(sys.argv) > 2 and sys.argv[2] == "runs":
        print(json.dumps(foreman_runs(sys.argv[3] if len(sys.argv) > 3 else "")))
        return
    now = datetime.now(timezone.utc).astimezone()
    print(json.dumps(snapshot(now)))


if __name__ == "__main__":
    main()
