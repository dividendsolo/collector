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
import hashlib
import json
import os
import platform
import plistlib
import re
import shlex
import shutil
import socket
import sqlite3
import stat
import subprocess
import sys
import time
from contextlib import closing
from datetime import datetime, timedelta, timezone

from readers import crontab, docker, hermes, launchd, network, ufw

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
HERMES_ON = CONFIG.get("hermes") != "no"
SCHEDULED_ON = CONFIG.get("scheduled") != "no"
CREW_ON = CONFIG.get("crew") != "no"
FOREMAN = os.path.expanduser(CONFIG["foreman_dir"]) if CONFIG.get("foreman_dir") and CREW_ON else None
PAUSE_FILE = os.path.join(HERMES, "runs-paused")
WAITING_PROFILE = CONFIG.get("waiting_profile")
if not isinstance(WAITING_PROFILE, str) or not re.match(r"^[a-z0-9_.-]+$", WAITING_PROFILE):
    WAITING_PROFILE = None
WAITING_STEP = os.path.join(HERMES, WAITING_PROFILE, "step.json") if WAITING_PROFILE else None
GH_BACKOFF = os.path.join(HERMES, "state", "gh-backoff.json")
HOST_BROKEN = "host-broken-"
PULL_DEPLOY_STATE = os.path.join(HERMES, "cron", "output", "pull-deploy", "state.json")
FOREMAN_RUNS = 20
CARD_RUN_CARDS = 400
FOREMAN_RUN_STOP = 3 * 3600
RUN_LOG_HEAD = 2000
RUN_LOG_TAIL = 40000
RUN_FILE = re.compile(r"^(?:build|review|split)-(.+?)-(\d+)-(\d{6}|\d{8}-\d{6})\.log$")
RUN_HEAD = re.compile(r"^# (\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) (\S+) in ")
FOREMAN_TICK = re.compile(r"^=== tick (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) ===\s*$")
FOREMAN_REF = re.compile(r"^(?:build|review|regate|merge|split) ([\w.-]+)#(\d+)\b")
FOREMAN_LOG_MAX = 64 * 1024 * 1024


def cron_dirs():
    yield "default", os.path.join(HERMES, "cron")
    for d in sorted(glob.glob(os.path.join(HERMES, "profiles/*/cron"))):
        yield d.split("/")[-2], d


def open_db(db):
    """Open a Hermes SQLite file to read. Older SQLite (macOS's /usr/bin/python3) cannot open a WAL file
    read-only when its -shm file is missing, so fall back to a normal open; only selects run on it."""
    try:
        con = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=2)
        con.execute("select 1 from sqlite_master limit 1")
        return con
    except sqlite3.Error:
        return sqlite3.connect(db, timeout=2)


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
    """job_id -> its last runs, newest first, from Hermes's executions table. A finished run whose Hermes session
    holds an effects record carries it too. `prompts` maps each agent job to its prompt: only those jobs match a
    current `local-<hash>` cron session by time. A session two runs claim goes to neither."""
    if not os.path.exists(db):
        return {}
    runs, sessions = {}, {}
    try:
        with closing(open_db(db)) as con:
            rows = con.execute("""select job_id, claimed_at, started_at, finished_at, status, error, delivery_outcome from (
                select *, row_number() over (partition by job_id order by claimed_at desc) n from executions) where n <= ?""", (keep,))
            for job_id, claimed, started, finished, status, error, delivery in rows:
                run = {"at": started or claimed, "finished": finished, "status": status,
                       "error": (error or "")[:300], "delivery": delivery}
                if finished:
                    session = run_session_id(state_db, job_id, run["at"], finished, (prompts or {}).get(job_id))
                    if session:
                        sessions.setdefault(session, []).append(run)
                runs.setdefault(job_id, []).append(run)
    except sqlite3.Error:
        pass
    for session, claimed_by in sessions.items():
        if len(claimed_by) == 1:
            claimed_by[0]["effects"] = run_effects(state_db, session)
    return runs


CARD_ACTION = re.compile(r"(?:^|[\n;&|]\s*)(?:[^\s]*/)?status\s+(set|close|comment|label)\b([^\n;&|]*)")
CARD_REF = re.compile(r"\b([A-Za-z0-9_.-]+)#(\d+)\b")
GH_ISSUE = re.compile(r"(?:^|[\n;&|]\s*)(?:[^\s]*/)?gh\s+issue\s+(create|comment|close)\b([^\n;&|]*)")
GH_ISSUE_REPO = re.compile(r"(?:-R|--repo)[=\s]+([\w.-]+/[\w.-]+)")
GH_ISSUE_NUMBER = re.compile(r"(?:^|\s)(\d+)(?=\s|$)|/issues/(\d+)\b")
INBOX_SEND = re.compile(r"(?:^|[\n;&|]\s*)(?:[^\s]*/)?inbox-send\b([^\n]*)")
GIT_WRITE = re.compile(r"(?:^|[\n;&|]\s*)(?:[^\s]*/)?git(?:\s+-[^\n;&|]*)?\s+(commit|push)\b([^\n;&|]*)")
GH_PR = re.compile(r"(?:^|[\n;&|]\s*)(?:[^\s]*/)?gh\s+pr\s+(create|merge)\b([^\n;&|]*)")
MAIL_SCRIPT = re.compile(
    r"(?:^|[\n;&|]\s*)(?:[^\s]*/)?(?:python3?|node|bun|bash|sh|\./)?\s*([^\s]*(?:mail|email)[^\s]*\.(?:py|sh|js|ts|mjs|rb))([^\n;&|]*)",
    re.I)
FILE_TOOLS = ("write_file", "patch")


def tokens_of(text):
    """Shell-like arguments of a command tail: quoted strings stay one token, and text shlex cannot read falls back
    to whitespace split."""
    try:
        return shlex.split(text, posix=True)
    except ValueError:
        return text.split()


def option_value(tokens, names):
    """The value after one option in a token list, for `--name value` and `--name=value`."""
    for i, token in enumerate(tokens):
        for name in names:
            if token == name and i + 1 < len(tokens):
                return tokens[i + 1]
            if token.startswith(name + "="):
                return token.split("=", 1)[1]
    return ""


def inbox_email(tail):
    """One `inbox-send` call -> {subject, to}. The message's first line is the subject, since inbox-send carries no
    subject field, and the recipient is its `--to` value or `lane`."""
    tokens = tokens_of(tail)
    message = []
    skip = False
    for token in tokens:
        if skip:
            skip = False
        elif token in ("--source", "--to", "--href", "--id"):
            skip = True
        elif token.startswith("-"):
            continue
        else:
            message.append(token)
    text = " ".join(message).strip()
    subject = text.splitlines()[0][:140] if text else "message"
    return {"subject": subject, "to": option_value(tokens, ("--to",)) or "lane"}


def resend_emails(text):
    """Emails described by a Resend payload in a tool call's command or code: subject and first recipient literal."""
    if not re.search(r"resend", text, re.I):
        return []
    subjects = [m[1] for m in re.findall(r"""["']subject["']\s*:\s*(["'])(.*?)\1""", text)]
    if not subjects:
        subjects = [m[1] for m in re.findall(r"""\bsubject\s*=\s*(["'])(.*?)\1""", text)]
    recipients = [m[1] for m in re.findall(r"""["']to["']\s*:\s*(?:\[\s*)?(["'])([^"']+)\1""", text)]
    if not recipients:
        recipients = [m[1] for m in re.findall(r"""\bto\s*=\s*(["'])([^"']+)\1""", text)]
    out = []
    for i, subject in enumerate(subjects):
        out.append({"subject": subject[:140], "to": recipients[i] if i < len(recipients) else ""})
    return out


def mail_script_emails(tail):
    """A mail script's own `--subject` and `--to` flags, when its command names one."""
    tokens = tokens_of(tail)
    subject = option_value(tokens, ("--subject", "-s"))
    to = option_value(tokens, ("--to", "-t"))
    if not (subject or to):
        return []
    return [{"subject": subject[:140], "to": to}]


def card_effects(text, out):
    for m in CARD_ACTION.finditer(text):
        ref = CARD_REF.search(m.group(2))
        if ref:
            out.append({"repo": ref.group(1), "card": int(ref.group(2)), "action": m.group(1)})
    for m in GH_ISSUE.finditer(text):
        action, tail = m.group(1), m.group(2)
        repo = GH_ISSUE_REPO.search(tail)
        number = GH_ISSUE_NUMBER.search(tail)
        out.append({"repo": repo.group(1) if repo else None,
                    "card": int(number.group(1) or number.group(2)) if number else None,
                    "action": action})


def commit_effects(text, out):
    for m in GIT_WRITE.finditer(text):
        action, tail = m.group(1), m.group(2)
        tokens = tokens_of(tail)
        detail = option_value(tokens, ("-m", "--message"))
        if action == "push":
            detail = " ".join(t for t in tokens if not t.startswith("-"))[:120]
        out.append({"action": action, "what": detail[:140]})
    for m in GH_PR.finditer(text):
        action, tail = m.group(1), m.group(2)
        tokens = tokens_of(tail)
        if action == "create":
            detail = option_value(tokens, ("--title", "-t"))
        else:
            detail = next((t for t in tokens if not t.startswith("-")), "")
        out.append({"action": "pr" if action == "create" else "merge", "what": detail[:140]})


def inside(full, root):
    root = os.path.normpath(root).rstrip(os.sep)
    return full == root or full.startswith(root + os.sep)


def file_effect(path, cwd, home=None):
    """A written path shown as the page shows it, or None when the file lands inside the run's own workspace or
    under its profile home (scratch included). A write under that home's `profiles/` belongs to another profile.
    A cwd of the user's home or `/` is no workspace: every path would sit inside it."""
    if not path:
        return None
    full = os.path.normpath(os.path.expanduser(path))
    if not os.path.isabs(full) and cwd:
        full = os.path.normpath(os.path.join(cwd, full))
    if cwd and os.path.normpath(cwd) not in (os.path.normpath(os.path.expanduser("~")), os.sep) and inside(full, cwd):
        return None
    if home and inside(full, home) and not inside(full, os.path.join(home, "profiles")):
        return None
    return shown_path(full)


def run_effects(state_db, session_id):
    """The outside effects of one Hermes session, read from its own tool calls: {cards, emails, commits, files}.
    A session with no tool calls, or a state.db with no such session, gives four empty lists."""
    empty = {"cards": [], "emails": [], "commits": [], "files": []}
    if not os.path.exists(state_db):
        return empty
    try:
        with closing(open_db(state_db)) as con:
            row = con.execute("select cwd from sessions where id = ?", (session_id,)).fetchone()
            cwd = row[0] if row else None
            calls = con.execute(
                "select tool_calls from messages where session_id = ? and tool_calls is not null "
                "and (active = 1 or active is null) order by timestamp, id", (session_id,)).fetchall()
    except sqlite3.Error:
        return empty
    cards, emails, commits, files = [], [], [], []
    for (raw,) in calls:
        try:
            parsed = json.loads(raw)
        except (TypeError, ValueError):
            continue
        for call in parsed if isinstance(parsed, list) else []:
            if not isinstance(call, dict):
                continue
            fn = call.get("function") if isinstance(call.get("function"), dict) else {}
            name = fn.get("name") or call.get("name") or ""
            args = fn.get("arguments") if isinstance(fn, dict) else call.get("arguments")
            try:
                args = json.loads(args) if isinstance(args, str) else args
            except ValueError:
                args = {}
            if not isinstance(args, dict):
                args = {}
            if name in FILE_TOOLS:
                path = file_effect(args.get("path") or args.get("file_path"), cwd,
                                   os.path.dirname(os.path.abspath(state_db)))
                if path:
                    files.append(path)
            command = args.get("command") if isinstance(args.get("command"), str) else ""
            code = args.get("code") if isinstance(args.get("code"), str) else ""
            if command:
                card_effects(command, cards)
                commit_effects(command, commits)
                for m in INBOX_SEND.finditer(command):
                    emails.append(inbox_email(m.group(1)))
                for m in MAIL_SCRIPT.finditer(command):
                    emails.extend(mail_script_emails(m.group(2)))
                emails.extend(resend_emails(command))
            if code:
                emails.extend(resend_emails(code))
    deduped = {}
    for kind, items in (("cards", cards), ("emails", emails), ("commits", commits), ("files", files)):
        seen, keep = set(), []
        for item in items:
            if isinstance(item, dict):
                key = tuple(sorted(item.items()))
            else:
                key = item
            if key not in seen:
                seen.add(key)
                keep.append(item)
        deduped[kind] = keep
    return deduped


def run_session_id(state_db, job_id, at, finished=None, prompt=None):
    """The id of the cron session an execution ran. An older Hermes names it `cron_<job_id>_*`, matched by start time
    (within ten minutes). A current Hermes names it `local-<hash>` with no job id: when `prompt` is given (the job runs
    an agent), the `cron` session that starts inside the run, and when several do, the one whose first user message
    holds the prompt. No single match gives None: a wrong session is worse than none."""
    if not (state_db and job_id and at and os.path.exists(state_db)):
        return None
    try:
        started = datetime.fromisoformat(at).timestamp()
        ended = datetime.fromisoformat(finished).timestamp() if finished else None
    except ValueError:
        return None
    try:
        with closing(open_db(state_db)) as con:
            row = con.execute(
                "select id from sessions where id glob ? and abs(started_at - ?) <= 600 "
                "order by abs(started_at - ?) limit 1",
                (f"cron_{job_id}_*", started, started)).fetchone()
            if row:
                return row[0]
            if prompt is None or ended is None:
                return None
            ids = [r[0] for r in con.execute(
                "select id from sessions where source = 'cron' and started_at between ? and ? "
                "and id not glob 'cron_*' order by abs(started_at - ?)", (started, ended, started))]
            if prompt and len(ids) > 1:
                ids = [i for i in ids if prompt in (first_user_message(con, i) or "")]
    except sqlite3.Error:
        return None
    return ids[0] if len(ids) == 1 else None


def first_user_message(con, session_id):
    row = con.execute("select content from messages where session_id = ? and role = 'user' "
                      "order by timestamp, id limit 1", (session_id,)).fetchone()
    return row[0] if row else None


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


JOB_OUTPUT_LINES = 40
JOB_OUTPUT_CHARS = 4000
LOG_TOKEN = re.compile(r"[^\s\"'`;|&<>]+\.log\b")
EXIT_CODE = re.compile(r"^script exited with code \d+$", re.I)
OUTPUT_LABEL = re.compile(r"^(?:stdout|stderr):$", re.I)


def shown_path(path):
    """A path the page shows: `~/.hermes/...` for anything under a Hermes home, whatever this user's home is."""
    at = path.find(os.sep + ".hermes" + os.sep)
    return "~" + path[at:] if at != -1 else path


def newest_run(lines):
    """The newest run in a wrapper's log: when the tail's last line appears earlier too, that earlier run ends there and
    the newest one starts after it. One run's log, or two runs that close differently, keeps every line."""
    if not lines:
        return lines
    last = lines[-1]
    earlier = [at for at, line in enumerate(lines[:-1]) if line == last]
    return lines[earlier[-1] + 1 :] if earlier else lines


def log_tail(path):
    """The last lines a run output or a log holds, without the document lines Hermes writes above and around them:
    the run header, and the exit code and `stderr:`/`stdout:` labels it adds to a failed script's text."""
    lines = [line.strip() for line in tail_text(path, 65536).splitlines()]
    kept = [
        line
        for line in lines
        if line and not line.startswith(("#", "**", "---")) and not EXIT_CODE.match(line) and not OUTPUT_LABEL.match(line)
    ]
    return "\n".join(newest_run(kept)[-JOB_OUTPUT_LINES:])[-JOB_OUTPUT_CHARS:]


def script_log(body):
    """The log file a job's script writes, when the script names one that exists: the first `.log` path it writes
    (`~/.hermes/logs/oss-release.log` and the like), since a wrapper script sends its whole output there."""
    for token in LOG_TOKEN.findall(body or ""):
        token = token.rsplit(":-", 1)[-1].rstrip("}")
        path = os.path.expanduser(token.replace("${HOME}", "~").replace("$HOME", "~"))
        if os.path.isabs(path) and os.path.isfile(path):
            return path
    return None


def job_log(home, job, body):
    """Why a failed run failed, as the job itself wrote it: the newest run output Hermes saved for the job, else the
    log its script writes. Returns the shown path the page names and the last lines it holds."""
    folder = os.path.join(home, "cron", "output", str(job.get("id") or ""))
    try:
        saved = sorted(n for n in os.listdir(folder) if n.endswith(".md"))
    except OSError:
        saved = []
    output = os.path.join(folder, saved[-1]) if saved else None
    text = log_tail(output) if output else ""
    if text and not all(EXIT_CODE.match(line) for line in text.splitlines()):
        return {"log_path": shown_path(output), "last_output": text}
    own = script_log(body)
    if own:
        return {"log_path": shown_path(own), "last_output": log_tail(own)}
    return {"log_path": shown_path(output)} if output else {}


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


DRY_RUNS_DIR = "dry-runs"
DRY_RUN_KEEP = 10
DRY_RUN_KINDS = ("email", "file", "card", "comment")


def dry_runs(home, script):
    """The newest ten dry-run reports a job wrote under `<home>/dry-runs/<script basename>/`, newest first. Each
    report is one JSON object: its job, `dry_run: true`, when, ok, and the effects it would have. A missing folder
    or a bad file is no report rather than an error, as every other read here is without its file."""
    name = os.path.basename((script or "").split()[0]) if script else ""
    if not name or name in (".", ".."):
        return []
    folder = os.path.join(home, DRY_RUNS_DIR, name)
    try:
        files = sorted(os.listdir(folder))
    except OSError:
        return []
    reports = []
    for filename in files:
        if filename.startswith(".") or not filename.endswith(".json"):
            continue
        try:
            with open(os.path.join(folder, filename), errors="replace") as f:
                row = json.load(f)
        except (OSError, ValueError):
            continue
        if not isinstance(row, dict) or row.get("job") != name or row.get("dry_run") is not True:
            continue
        if not isinstance(row.get("at"), str):
            continue
        effects = []
        for effect in row.get("effects") or []:
            if not isinstance(effect, dict) or effect.get("kind") not in DRY_RUN_KINDS:
                continue
            effects.append({"kind": effect["kind"], "target": str(effect.get("target") or "")[:500],
                            "detail": str(effect.get("detail") or "")[:500]})
        reports.append({"job": name, "dry_run": True, "at": row.get("at"), "ok": bool(row.get("ok")),
                        "effects": effects})
    reports.sort(key=lambda report: str(report.get("at") or ""), reverse=True)
    return reports[:DRY_RUN_KEEP]


def hermes_jobs(now):
    jobs = []
    for profile, d in cron_dirs():
        path = os.path.join(d, "jobs.json")
        if not os.path.exists(path):
            continue
        with open(path) as f:
            listed, reason = hermes.read(f.read())
        if reason in (hermes.NOT_JSON, hermes.NO_LIST):
            raise ValueError(f"{path}: {reason}")
        home = os.path.dirname(d)
        counts = run_counts(os.path.join(d, "executions.db"), now)
        prompts = {j.get("id"): j.get("prompt") or "" for j in listed if not j.get("no_agent")}
        history = recent_runs(os.path.join(d, "executions.db"), state_db=os.path.join(home, "state.db"),
                              prompts=prompts)
        for j in listed:
            h, day, fails = counts.get(j.get("id"), (0, 0, 0))
            spath = script_path(home, j.get("script"))
            body = read_text(spath) if spath else None
            failed = bool(j.get("last_status")) and not str(j.get("last_status")).startswith("ok")
            skills = list(j.get("skills") or []) + ([j["skill"]] if j.get("skill") else [])
            jobs.append({
                "scheduler": "Hermes" if profile == "default" else f"Hermes ({profile})",
                "id": j.get("id"),
                "name": j.get("name"),
                "schedule": (j.get("schedule") or {}).get("display") or j.get("schedule_display"),
                "state": j.get("state"),
                "enabled": bool(j.get("enabled")),
                "script": j.get("script"),
                "agent": not j.get("no_agent") and not j.get("script"),
                "last_run_at": j.get("last_run_at"),
                "last_status": j.get("last_status"),
                "last_error": (j.get("last_error") or j.get("last_delivery_error") or "")[:300],
                "next_run_at": j.get("next_run_at"),
                "failure_streak": j.get("failure_streak") or 0,
                "runs_1h": h,
                "runs_24h": day,
                "fails_24h": fails,
                "profile": profile,
                "schedule_raw": (j.get("schedule") or {}).get("expr") or (j.get("schedule") or {}).get("display"),
                "prompt": (j.get("prompt") or "")[:20000],
                "prompt_chars": len(j.get("prompt") or ""),
                "skills": skills,
                "model": j.get("model") or j.get("model_snapshot"),
                "provider": j.get("provider") or j.get("provider_snapshot"),
                "deliver": j.get("deliver"),
                "workdir": j.get("workdir"),
                "created_at": j.get("created_at"),
                "paused_reason": j.get("paused_reason"),
                "total_runs": (j.get("repeat") or {}).get("completed"),
                "script_path": spath,
                "script_body": body,
                **script_size(spath),
                **(job_log(home, j, body) if failed else {}),
                "runs": history.get(j.get("id"), []),
                "dry_runs": dry_runs(home, j.get("script")),
            })
    return jobs


LAUNCHD_START = re.compile(r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})Z \S.* started$", re.M)
LAUNCHD_TAIL = 1_048_576


def launchd_times(logs, interval):
    for path in logs:
        starts = LAUNCHD_START.findall(tail_text(path, size=LAUNCHD_TAIL))
        if starts:
            last = datetime.strptime(starts[-1], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)
            out = {"last_run_at": last.isoformat(), "failure_streak": None}
            if interval:
                out["next_run_at"] = (last + timedelta(seconds=interval)).isoformat()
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
        jobs[-1].update(launchd_times(jobs[-1]["logs"], p.get("StartInterval")))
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
            "state": active,
            "enabled": active != "inactive",
            "script": service,
            "agent": False,
            "last_run_at": timer_time(show_value(block, "LastTriggerUSec"), now.tzinfo),
            "last_status": service_status(show_value(service_block, "ExecMainStatus"),
                                          show_value(service_block, "Result")) if ran else None,
            "last_error": "",
            "next_run_at": timer_time(show_value(block, "NextElapseUSecRealtime"), now.tzinfo),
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
    crontab. A `scheduled` no answers the install's question with no: none of either shows."""
    if not SCHEDULED_ON:
        return []
    return launchd_jobs() + crontab_jobs(now)


def systemd_jobs(now):
    """Every systemd timer on this machine, the system's and this user's, each with its next run, its last run
    and the last exit of the service it starts. A machine with no systemd, or none running (a Mac, a
    container), has no timers and shows no error."""
    jobs = []
    for scope in ([], ["--user"]):
        listed = read_command(["systemctl", *scope, "list-timers", "--all", "--no-pager", "--no-legend"])
        if not listed:
            continue
        units = timer_units(listed)
        if not units:
            continue
        timers = read_command(["systemctl", *scope, "show", "--no-pager",
                               "-p", "Id", "-p", "ActiveState", "-p", "TimersCalendar",
                               "-p", "NextElapseUSecRealtime", "-p", "LastTriggerUSec",
                               *[u for u, _ in units]]) or ""
        services = sorted({s for _, s in units if s})
        exits = read_command(["systemctl", *scope, "show", "--no-pager",
                              "-p", "Id", "-p", "ExecMainStatus", "-p", "Result", "-p", "ExecMainExitTimestamp",
                              *services]) or ""
        jobs += parse_timers(listed, timers, exits, now)
    return jobs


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


def seconds(etime):
    """ps etime ([[dd-]hh:]mm:ss) -> seconds."""
    days, _, rest = etime.strip().rpartition("-")
    parts = [int(x) for x in rest.split(":")]
    while len(parts) < 3:
        parts.insert(0, 0)
    return int(days or 0) * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2]


def process_lines(out):
    """(pid, etime, command) for each line of `ps -axo pid=,etime=,command=`."""
    for line in out.splitlines():
        parts = line.split(None, 2)
        if len(parts) == 3:
            yield parts[0], parts[1], parts[2]


CLAUDE_HELPERS = ("daemon", "bg-pty-host", "bg-spare")
CLAUDE_HELPER_FLAGS = ("--bg-pty-host", "--bg-spare", "--daemon-worker")


def claude_helper(args):
    """True when the arguments after the program name are one of Claude Code's own helpers rather than a session
    (collector#34). A helper's marker is a flag or a subcommand, so it sits in the first arguments, before the `--`
    that opens the session it hosts and before any prompt: a session whose prompt says the word
    (`claude -p restart the daemon`) stays a session, and so does `claude --session-id ...`."""
    words = [arg.split("=", 1)[0] for arg in (args or "").split()[:3]]
    if not words:
        return False
    return words[0] in CLAUDE_HELPERS or any(word in CLAUDE_HELPER_FLAGS for word in words)


DESKTOP_APP_CLAUDE = re.compile(r"/Claude/claude-code/[^/]+/[^/]+/claude\.app/Contents/MacOS/claude(?:\s|$)")


AGENT_SDK_CLAUDE = re.compile(r"/claude-agent-sdk[^/\s]*/claude(?:\s|$)")


def desktop_app(command):
    """True for the Claude Code the Claude desktop app runs for its Code tab, and for the headless Claude a tool runs
    through the Claude Agent SDK (deepsec started 13 at once in one repo, 2026-12-04): the owner does not want those on
    the board as sessions."""
    return bool(DESKTOP_APP_CLAUDE.search(command or "") or AGENT_SDK_CLAUDE.search(command or ""))


def tool_of(command):
    """The coding tool one process runs: 'claude', 'codex', or None. An npm shim shows as `node .../codex.js`, so the
    program and its first argument are both read; a name that only holds the word (`claudette`, `codex-notes`) is not
    the tool. Claude Code's own helpers carry its name too and are not sessions, so they come back None (collector#34)."""
    if desktop_app(command):
        return None
    tokens = (command or "").split(None, 2)
    for i, token in enumerate(tokens[:2]):
        name = re.sub(r"\.(?:js|cjs|mjs|exe)$", "", os.path.basename(token))
        if name == "claude" and claude_helper(" ".join(tokens[i + 1:]) if len(tokens) > i + 1 else ""):
            return None
        if name in ("claude", "codex", "pi"):
            return name
        if name.startswith("codex-") and any(target in name for target in ("linux", "darwin", "windows", "musl", "gnu")):
            return "codex"
    return None


TOOL_NAMES = {"claude": "Claude Code", "codex": "Codex", "pi": "Pi"}

PI_PROVIDERS = {"claude-code": "Claude subscription"}


def under_pi(pid, parents, commands, depth=4):
    """True when a process runs under a Pi session: the `claude -p` Pi starts to reach the Claude subscription. It is
    Pi's own backend, not a Claude Code session of its own, so the Pi row stands for it (2026-11-04)."""
    seen, current = {pid}, parents.get(pid)
    while current and current not in seen and depth:
        if tool_of(commands.get(current) or "") == "pi":
            return True
        seen.add(current)
        current, depth = parents.get(current), depth - 1
    return False


def worktree_place(path):
    """(repo, card) when a folder sits in a card worktree (<repo>/.worktrees/<something>-<card>), else None."""
    m = re.search(r"/([\w.-]+)/\.worktrees/[^/]*-(\d+)(?:/|$)", path or "")
    return (m.group(1), int(m.group(2))) if m else None


def session_place(cwd, branch=None, root=None):
    """(repo, card) for a session's folder: the repo it runs in, and the card when the folder is a card worktree —
    the path of one of the foreman's worktrees, or a checkout on an agent/<card> branch. (None, None) outside a repo,
    which the page shows as "no repo"."""
    place = worktree_place(cwd)
    if place:
        return place
    if not root:
        return (None, None)
    m = re.fullmatch(r"agent/(\d+)", (branch or "").strip())
    return (os.path.basename(root.rstrip("/")) or None, int(m.group(1)) if m else None)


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
    except (OSError, subprocess.SubprocessError):
        return None
    return next((line[1:] for line in out.splitlines() if line.startswith("n/")), None)


def tail_text(path, size=65536):
    """The last bytes of a file: a session file can run to megabytes, and its newest lines say what is true now."""
    try:
        with open(path, "rb") as f:
            f.seek(max(0, os.path.getsize(path) - size))
            return f.read().decode(errors="ignore")
    except OSError:
        return ""


def model_in(text):
    """The last model a session file names, or None. `<synthetic>` is Claude Code's own placeholder, not a model."""
    for model in reversed(re.findall(r'"model"\s*:\s*"([^"]+)"', text or "")):
        if not model.startswith("<"):
            return model
    return None


def newest_file(paths):
    """The newest file of a list, or None when there is none (or one vanished under us)."""
    try:
        return max(paths, key=os.path.getmtime) if paths else None
    except OSError:
        return None


def claude_model(cwd, home=HOME):
    """{"model": name} when a running Claude Code session in this folder recorded one under ~/.claude/projects,
    else {}. Claude Code names a folder there after its path, with dots and slashes as dashes."""
    if not cwd:
        return {}
    slug = cwd.replace("/", "-").replace(".", "-")
    path = newest_file(glob.glob(os.path.join(home, ".claude", "projects", slug, "*.jsonl")))
    model = model_in(tail_text(path)) if path else None
    return {"model": model} if model else {}


def codex_model(cwd, home=HOME):
    """{"model": name} when a running Codex session in this folder recorded one in its rollout file under
    ~/.codex/sessions, else {}. Codex writes one jsonl per session, its first line naming the folder it runs in."""
    if not cwd:
        return {}
    files = glob.glob(os.path.join(home, ".codex", "sessions", "**", "*.jsonl"), recursive=True)
    try:
        files = sorted(files, key=os.path.getmtime, reverse=True)[:20]
    except OSError:
        files = files[:20]
    for path in files:
        try:
            with open(path, errors="replace") as f:
                head = f.readline(4000)
        except OSError:
            continue
        m = re.search(r'"cwd"\s*:\s*"([^"]*)"', head)
        if not m or m.group(1).rstrip("/") != cwd.rstrip("/"):
            continue
        model = model_in(tail_text(path))
        return {"model": model} if model else {}
    return {}


def pi_model(cwd, home=HOME):
    """{"model": name, "provider": words} from the newest Pi session file for this folder, else {}. Pi keeps one jsonl
    per session under ~/.pi/agent/sessions/--<path with dashes>--. Its own model id can be `default` (the provider
    picks), so the last real model the provider reported wins over it."""
    if not cwd:
        return {}
    slug = "--" + cwd.strip("/").replace("/", "-") + "--"
    path = newest_file(glob.glob(os.path.join(home, ".pi", "agent", "sessions", slug, "*.jsonl")))
    text = tail_text(path) if path else ""
    models = [m for m in re.findall(r'"model"\s*:\s*"([^"]+)"', text) if m != "default" and not m.startswith("<")]
    providers = re.findall(r'"provider"\s*:\s*"([^"]+)"', text)
    row = {}
    if models:
        row["model"] = models[-1]
    if providers:
        row["provider"] = PI_PROVIDERS.get(providers[-1], providers[-1])
    return row


def tool_model(tool, cwd, home=HOME):
    """What a tool's own session files say about a session in this folder: {"model": name}, or {} when it recorded
    none. Nothing here goes near the network."""
    if tool == "pi":
        return pi_model(cwd, home)
    return claude_model(cwd, home) if tool == "claude" else codex_model(cwd, home)


def is_tmux(command):
    """True when one `ps` line is tmux itself, server or client. A pid the read holds no line for is not tmux."""
    name = os.path.basename(command.split(None, 1)[0]) if (command or "").strip() else ""
    return name == "tmux" or name.startswith("tmux:")


def in_tmux(pid, parents, commands, depth=8):
    """True when a process runs inside tmux: one of its ancestors is tmux. `parents` maps a pid to the pid it runs
    under and `commands` a pid to its own command line, both from the same `ps` read of the machine. A parent the read
    does not hold, or a chain longer than `depth`, is not tmux, and the row keeps reading what it read before
    (collector#37)."""
    seen, current = {pid}, parents.get(pid)
    while current and current not in seen and depth:
        if is_tmux(commands.get(current)):
            return True
        seen.add(current)
        current, depth = parents.get(current), depth - 1
    return False


def tool_rows(out, facts, models=None, skip=(), parents=None):
    """One row per running Claude Code or Codex session, named as the tool names itself ("Claude Code", "Codex"): the
    repo and card its folder is a card worktree for, and how long it has run. `facts` maps a pid to (folder, branch,
    checkout top level) and `models` maps (tool, folder) to what the tool's session files record. One Codex session per
    folder: Codex's npm shim and the binary under it are two processes of one run, so the longest-lived process is the
    one that shows. Every Claude Code process left once its helpers are gone is a session of its own, so two in one
    folder are two rows (collector#34: 3 sessions in the home folder showed as 1). `skip` holds the pids of processes
    another reader already shows. A session under tmux carries
    `"tmux": True` (collector#37), from `parents`, the pid -> parent map of the same `ps` read; the page's Running for
    cell reads `tmux` for it instead of `interactive`."""
    models, parents = models or {}, parents or {}
    commands = {pid: command for pid, _, command in process_lines(out)}
    found = {}
    for pid, etime, command in process_lines(out):
        if pid in skip:
            continue
        tool = tool_of(command)
        if not tool or (tool == "claude" and under_pi(pid, parents, commands)):
            continue
        cwd, branch, root = facts.get(pid, (None, None, None))
        key = (tool, cwd or f"pid {pid}", pid if tool in ("claude", "pi") else "")
        if key in found and found[key]["seconds"] >= seconds(etime):
            continue
        repo, card = session_place(cwd, branch, root)
        row = {"repo": repo, "kind": "session", "card": card, "seconds": seconds(etime),
               "type": "agent", "name": TOOL_NAMES[tool], **models.get((tool, cwd), {})}
        if in_tmux(pid, parents, commands):
            row["tmux"] = True
        pane = re.search(r"/sessions/collector/pane-(\d+)\b", command or "")
        if pane:
            row["pane"] = "%" + pane.group(1)
        found[key] = row
    return [found[k] for k in sorted(found)]


NO_TERMINAL = {"?", "??", ""}


def process_ttys():
    """pid -> the terminal each process runs on, from `ps -axo pid=,tty=`: `??` on macOS and `?` on Linux for none."""
    ttys = {}
    for line in (read_command(["ps", "-axo", "pid=,tty="]) or "").splitlines():
        fields = line.split()
        if len(fields) == 2:
            ttys[fields[0]] = fields[1]
    return ttys


def headless(pid, ttys):
    """True for a coding tool with no terminal: a script or another tool runs it (deepsec ran 13 Claude processes
    through the Claude Agent SDK, 2026-12-04), so it is not a session a person has open."""
    return ttys is not None and ttys.get(pid, "") in NO_TERMINAL


def tool_sessions(out, skip=(), parents=None, ttys=None):
    """Every running Claude Code or Codex session on this machine, with the model its own session files record and
    whether it runs inside tmux (collector#37). `skip` holds the pids of processes another reader already shows.
    `ttys` maps a pid to its terminal; a tool with none is not a session."""
    facts, models = {}, {}
    parents = parents or {}
    skip = set(skip) | {pid for pid, _, _ in process_lines(out) if headless(pid, ttys)}
    commands = {pid: command for pid, _, command in process_lines(out)}
    for pid, _, command in process_lines(out):
        if pid in skip:
            continue
        tool = tool_of(command)
        if not tool or (tool == "claude" and under_pi(pid, parents, commands)):
            continue
        cwd = process_cwd(pid)
        branch, root = git_facts(cwd)
        facts[pid] = (cwd, branch, root)
        if cwd and (tool, cwd) not in models:
            models[(tool, cwd)] = tool_model(tool, cwd)
    return tool_rows(out, facts, models, skip, parents)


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
            if not session:
                return None
            used = con.execute("SELECT model, billing_provider FROM session_model_usage WHERE session_id = ? AND task = '' "
                               "ORDER BY last_seen DESC LIMIT 1", (session[0],)).fetchone()
    except sqlite3.Error:
        return None
    model, provider = used or session[1:]
    return {"model": model, "provider": provider}


RUNNERS = {"bun", "node", "deno", "next", "ruby", "npx", "pnpm", "yarn"}
SUBCOMMANDS = {"run", "exec", "x"}
WRAPPERS = {"env", "sudo", "nice", "ionice", "nohup", "setsid", "stdbuf", "command", "exec", "script"}
SHELLS = {"sh", "bash", "zsh", "dash", "ksh"}


def program_name(command, depth=0):
    """The program a process runs, as a person would name it: `bun start`, `next-server`, `node next-server`. Wrappers
    and flags are dropped, a shell's own argument is read for the program inside it, and an interpreter or runner is
    named with the script under it. The ports it listens on are their own cell, so they are not here."""
    text = re.sub(r"^\s*cd\s+\S+\s*(?:&&|;|\|\|)\s*", "", command or "")
    tokens = text.split("&&")[-1].split()
    i = 0
    while i < len(tokens):
        token = tokens[i]
        if token.startswith("-") or "=" in token or token in WRAPPERS:
            i += 1
        elif os.path.basename(token) == "timeout":
            i += 2
        else:
            break
    if i >= len(tokens):
        return ""
    name = os.path.basename(tokens[i])
    if name in SHELLS:
        flag = next((j for j in range(i + 1, len(tokens)) if tokens[j].startswith("-") and "c" in tokens[j]), None)
        if flag is None or flag + 1 >= len(tokens) or depth > 2:
            return name
        return program_name(" ".join(tokens[flag + 1:]), depth + 1)
    if name in RUNNERS or re.fullmatch(r"python[\d.]*", name):
        rest = tokens[i + 1: i + 3]
        if name.startswith("python") and rest and rest[0] == "-m":
            rest = tokens[i + 2: i + 3]
        if rest and rest[0] in SUBCOMMANDS:
            rest = rest[1:]
        if rest and not rest[0].startswith("-"):
            name = f"{name} {os.path.basename(rest[0])}"
    return name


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
    """What each network tool on this machine printed, handed to `network.read`."""
    ssh = sshd_read()
    linux = platform.system() == "Linux"
    texts = {
        "addresses": interface_addresses(),
        "ps": read_command(["ps", "-axo", "pid=,ppid=,user=,etime=,comm="]) or "",
        "ps_args": read_command(["ps", "-axo", "pid=,args="]) if linux else None,
        "ssh_text": ssh[1] if ssh else None,
        "ssh_source": ssh[0] if ssh else None,
        "firewall": firewall_read(),
        "netmap": tailnet_netmap_text(),
        "tailnet_status": tailnet_status_text(),
    }
    if platform.system() == "Darwin":
        texts["sw_vers"] = read_command(["sw_vers"])
    else:
        texts["os_release"] = read_text("/etc/os-release") if os.path.exists("/etc/os-release") else None
    if linux:
        texts["ss_listen"] = read_command(["sudo", "-n", "ss", "-tulnp"]) or read_command(["ss", "-tulnp"]) or ""
        texts["ss_established"] = read_command(["ss", "-tnpi"]) or ""
    else:
        texts["lsof_listen"] = (read_command([LSOF, "-nP", "-iTCP", "-sTCP:LISTEN"]) or "") + "\n" + (
            read_command([LSOF, "-nP", "-iUDP"]) or "")
        texts["lsof_established"] = read_command([LSOF, "-nP", "-iTCP", "-sTCP:ESTABLISHED"]) or ""
        texts["nettop"] = read_command([NETTOP, "-P", "-L", "1", "-n", "-J", NETTOP_FIELDS]) or ""
    return texts


def network_read():
    """This machine's Network section (collector#65, collector#66): what it listens on, who can connect to it, what
    it is connected out to, and what its sshd allows. No ss and no lsof is not an error — the section reads empty,
    the way every other read here does without its tool."""
    value, _ = network.read(network_texts())
    return value


def child_pids(links=None):
    """pid -> the pids started under it, from `ps -axo pid=,ppid=`. A leftover often holds no socket itself: the
    server it started listens (a shell runs `bun start`, and the server under that holds the port)."""
    children = {}
    for pid, ppid in parent_links() if links is None else links:
        children.setdefault(ppid, []).append(pid)
    return children


def parent_links():
    """(pid, ppid) for each line of `ps -axo pid=,ppid=`: one read of the machine's parentage, which both the children
    map (a leftover's server) and the walk up to tmux (collector#37) are built from. A process that is its own parent
    says nothing: read as a parent it would only make a loop."""
    links = []
    for line in (read_command(["ps", "-axo", "pid=,ppid="]) or "").splitlines():
        fields = line.split()
        if len(fields) == 2 and fields[0] != fields[1]:
            links.append((fields[0], fields[1]))
    return links


def parent_pids(links=None):
    """pid -> the pid it runs under, the same `ps -axo pid=,ppid=` read the other way."""
    return dict(parent_links() if links is None else links)


def descendants(pids, children, depth=3):
    """`pids` and everything started under them, a few levels deep: `script` runs a shell, the shell runs `bun start`,
    and the server under that holds the port."""
    seen, level = list(pids), list(pids)
    while level and depth:
        level = [kid for pid in level for kid in children.get(pid, []) if kid not in seen]
        seen.extend(level)
        depth -= 1
    return seen


def worktree_rows(out, steps=(), verifying=(), ports=None, children=None):
    """One row per card worktree with a process in it, from `ps -axo pid=,etime=,command=` output: a Hermes agent
    working in a worktree is its own row, named after its profile with the model that profile records. A worktree the
    work script says it is on now — a live step file in `steps`, or a key in `verifying`, a worktree a verify run
    matched — gets no row here: `running_agents` writes that row from the step. Anything else is a leftover, a process
    nothing is working for: its own row, named after the program it runs and the port it listens on (`ports`, with
    `children` to reach the process that holds the socket), never after the work script (2026-10-25: "Foreman
    should never show building")."""
    ports, children = ports or {}, children or {}
    stepped = {(st.get("repo"), st.get("card")) for st in steps}
    found = {}
    for pid, etime, line in process_lines(out):
        m = re.search(r"/([\w.-]+)/\.worktrees/(build|review)-(\d+)", line)
        if not m:
            continue
        key = (m.group(1), m.group(2), int(m.group(3)))
        row = found.setdefault(key, {"repo": key[0], "kind": key[1], "card": key[2], "type": "script",
                                     "name": None, "seconds": -1, "command": "", "pids": []})
        row["pids"].append(pid)
        if seconds(etime) >= row["seconds"]:
            row.update(seconds=seconds(etime), command=line)
        profile = re.search(r"(?:^|[\s'\"])-p'?,?\s+'?([\w.-]+)'?,?\s+'?chat\b", line)
        if profile:
            row.update(type="agent", name=profile.group(1))
            path = re.search(r"(/[^\s'\"`]*/\.worktrees/(?:build|review)-\d+)", line)
            if path and "model" not in row:
                row.update(agent_model(profile.group(1), path.group(1)) or {})
    rows = []
    for key, row in found.items():
        command, pids = row.pop("command", ""), row.pop("pids", [])
        if row["type"] == "agent":
            rows.append(row)
            continue
        if (key[0], key[2]) in stepped or key in verifying:
            continue
        row.update(type="leftover", kind="leftover", name=program_name(command))
        listening = sorted({port for pid in descendants(pids, children) for port in ports.get(pid, [])})
        if listening:
            row["port"] = listening[0]
        rows.append(row)
    return rows


def running_agents():
    """One row per agent run: a Hermes agent working in a card worktree (<repo>/.worktrees/<build|review>-<card>),
    a running Claude Code or Codex session, with its own folder, card and model, the work script on the cards it says
    it is on now, and the process left behind in a worktree nothing works on. While a verify run is going on for the
    card's commit, the row shows that verify and its own time."""
    out = read_command(["ps", "-axo", "pid=,etime=,command="]) or ""
    links = parent_links()
    steps, verifies = work_steps(), verify_runs()
    heads = verify_heads() if verifies else {}
    found = {}
    for row in worktree_rows(out, steps=steps, verifying={heads[c] for c, _, _ in verifies if c in heads},
                             ports=listen_ports(), children=child_pids(links)):
        found[(row["repo"], row["kind"], row["card"])] = row
    found = step_rows(found, steps, int(time.time()))
    for commit, feature, secs in sorted(verifies, key=lambda v: v[2]):
        key = heads.get(commit)
        if not key:
            continue
        row = found.setdefault(key, {"repo": key[0], "kind": key[1], "card": key[2], "type": "script", "name": WORK_SCRIPT})
        row.update(kind="verify", feature=feature, seconds=secs)
    return ([found[k] for k in sorted(found)] + tool_sessions(out, ttys=process_ttys(),
                                                             parents=parent_pids(links)))


def step_rows(found, steps, now):
    for st in steps:
        rows = [k for k in found if (k[0], k[2]) == (st["repo"], st["card"])]
        agents = [k for k in rows if found[k]["type"] == "agent"]
        if not agents:
            for k in rows:
                del found[k]
            agents = [(st["repo"], st["step"], st["card"])]
            found[agents[0]] = {
                "repo": st["repo"], "kind": st["step"], "card": st["card"], "type": "script", "name": WORK_SCRIPT,
                "seconds": max(0, now - st["since"]),
                "stepSeconds": max(0, now - st.get("stepSince", st["since"])),
                **({"waitingForGate": True} if st.get("waitingForGate") else {})}
        wait = step_wait(st.get("wait"), now)
        for k in agents if wait else ():
            found[k]["wait"] = wait
    return found


def step_wait(wait, now):
    if not isinstance(wait, dict) or not isinstance(wait.get("on"), str):
        return None
    until = wait.get("until")
    if not isinstance(until, (int, float)) or until <= now:
        return None
    return {"on": wait["on"], "why": wait.get("why") if isinstance(wait.get("why"), str) else None, "until": int(until)}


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


def profile_fallbacks(config_path):
    """The fallback providers of a Hermes config.yaml, in order (`fallback_providers:` list), read with a regex."""
    try:
        text = open(config_path).read()
    except OSError:
        return []
    block = re.search(r"^fallback_providers:[ \t]*\n((?:[ \t]+.*\n?)*)", text, re.M)
    return re.findall(r"^[ \t]*-[ \t]*provider:[ \t]*(\S+)", block.group(1), re.M) if block else []


def hermes_profiles():
    """Every Hermes agent profile on this machine (and the default one), with its role, model, and last session."""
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
                    "fallbacks": profile_fallbacks(os.path.join(d, "config.yaml"))})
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
        out.append({"repo": repo, "line": marker_line(text), "error": first_error(log),
                    **failed_tests(log)})
    return out


def marker_line(text):
    """A host-broken file's one line: the `why` of the foreman's JSON block, or the first line of a text
    marker written before it."""
    try:
        block = json.loads(text)
    except ValueError:
        block = None
    why = block.get("why") if isinstance(block, dict) else None
    if isinstance(why, str) and why.strip():
        return why.strip()
    return text.splitlines()[0] if text else ""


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


def at_epoch(day, clock):
    """The epoch second of a local date and time, written the way this machine writes both."""
    try:
        return int(datetime.strptime(f"{day} {clock}", "%Y-%m-%d %H:%M:%S").timestamp())
    except ValueError:
        return None


def run_log_text(path, head=RUN_LOG_HEAD, tail=RUN_LOG_TAIL):
    """One run's log: whole when it is short, else its start and its end, since the report the agent wrote and
    its `RESULT:` line are the last things in the file."""
    try:
        if os.path.getsize(path) <= head + tail:
            with open(path, errors="replace") as f:
                return f.read()
        with open(path, errors="replace") as f:
            first = f.read(head)
    except OSError:
        return ""
    return first + "\n\n… the middle of this log was left out\n\n" + tail_text(path, tail)


def foreman_runs(profile, directory=FOREMAN, limit=FOREMAN_RUNS):
    """The newest runs one profile wrote on this machine, newest first: the `<kind>-<repo>-<card>-<stamp>.log`
    files in the foreman's scratch dir whose first line names that profile. The first line carries the start
    (`# <date> <time> <profile> in <path>`), the file's own modification time is the end, and each row keeps the
    run's text so the page can read the agent's report and its `RESULT:` line. With them go the lines
    `foreman.log` wrote about those runs' cards, each with the tick it sits under (the next function)."""
    if not profile or not directory:
        return {"runs": [], "lines": []}
    try:
        found = [(os.path.join(directory, n), os.path.getmtime(os.path.join(directory, n)))
                 for n in os.listdir(directory) if n.endswith(".log")]
    except OSError:
        return {"runs": [], "lines": []}
    runs = []
    for path, ended in sorted(found, key=lambda p: p[1], reverse=True):
        try:
            with open(path, errors="replace") as f:
                head = f.readline().rstrip("\n")
        except OSError:
            continue
        m = RUN_HEAD.match(head)
        if not m or m.group(3) != profile:
            continue
        started = at_epoch(m.group(1), m.group(2))
        if started is None:
            continue
        runs.append({"file": os.path.basename(path), "started": started, "ended": int(ended),
                     "text": run_log_text(path)})
        if len(runs) >= limit:
            break
    return {"runs": runs, "lines": foreman_lines(directory, runs)}


def crew_run_files(start, end, directory=FOREMAN):
    """The foreman's run logs that may overlap one window, each with the time its file was last written (the run's
    end), for the Crew page's replay. The window's picture needs the runs that started before it and ended inside
    it, so a file counts when its end falls in the window or within a run's own two-hour stop after it. No name is
    read or parsed here; a file's modification time is the coarse filter, and `lib/crew-replay.ts` reads the name.
    The answer carries this machine's UTC offset, because the name's own date is this machine's wall clock.
    No foreman folder: nothing to replay on this machine, and the caller says so."""
    if not directory:
        return {"present": False, "files": []}
    try:
        names = os.listdir(directory)
    except OSError:
        return {"present": False, "files": []}
    files = []
    for name in names:
        if not name.endswith(".log") or not RUN_FILE.match(name):
            continue
        try:
            ended = os.path.getmtime(os.path.join(directory, name))
        except OSError:
            continue
        if start <= ended <= end + FOREMAN_RUN_STOP:
            files.append({"file": name, "ended": int(ended)})
    return {"present": True, "offset": int(time.localtime(start).tm_gmtoff),
            "files": sorted(files, key=lambda f: f["ended"])}


def foreman_lines(directory, runs, name="foreman.log", since=None):
    """The foreman's own lines about the cards these runs worked: the PR it opened, the gate's answer, the
    review's verdict and the merge say how a run ended, and its other lines about the card (a refused Hermes
    chat, a base branch that fails its own checks) say why nothing ran. Each line carries the tick above it,
    which is when the foreman wrote it. `since` is `{(repo, card): time}`, and then only the lines from that time
    on count, which is one card's newest run and not its whole history."""
    cards = {}
    for r in runs:
        m = RUN_FILE.match(r["file"])
        if m:
            cards.setdefault(m.group(1), set()).add(int(m.group(2)))
    if not cards:
        return []
    path = os.path.join(directory, name)
    try:
        if os.path.getsize(path) > FOREMAN_LOG_MAX:
            return []
        with open(path, errors="replace") as f:
            text = f.read()
    except OSError:
        return []
    out, tick = [], None
    for line in text.splitlines():
        stamp = FOREMAN_TICK.match(line)
        if stamp:
            tick = at_epoch(stamp.group(1)[:10], stamp.group(1)[11:])
            continue
        m = FOREMAN_REF.match(line)
        if not m or int(m.group(2)) not in cards.get(m.group(1), ()):
            continue
        if since is None or (tick is not None and tick >= since.get((m.group(1), int(m.group(2))), 0)):
            out.append({"at": tick, "text": line})
    return out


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
        stamp = RUN_HEAD.match(head)
        started = at_epoch(stamp.group(1), stamp.group(2)) if stamp else None
        if started is None:
            continue
        seen.add(key)
        since[key] = started
        runs.append({"file": name, "started": started, "ended": int(ended)})
        if len(runs) >= cards:
            break
    return {"runs": runs, "lines": foreman_lines(directory, runs, since=since)}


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


CREW_SLOTS = (("build-1", "build"), ("build-2", "build"), ("review", "review"))


def crew_kinds():
    """Run kinds that are never a crew slot's card run: a session row and a leftover."""
    return {"session", "leftover"}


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


FALLBACK_SWITCH = re.compile(r"^(?:\u26a0\ufe0f?\s*)?Primary\b[^—–]*?\s[—–-]\s*switching to fallback"
                             r"(?:\s*:\s*(?:[^\s/:]+\s*/\s*)?([^\s,;]+))?", re.I)
SWITCH_CAUSES = (
    (re.compile(r"auth failed|login refused", re.I), "login"),
    (re.compile(r"credits? (?:are )?exhausted|out of credits|purchase credits", re.I), "credits"),
    (re.compile(r"rate[- ]limit", re.I), "rate"),
    (re.compile(r"quota exhausted", re.I), "limit"),
)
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
            cause = switch_cause(line) or (pending[0] if pending else "limit")
            steps.append({"from": steps[-1]["to"] if steps else default,
                          "to": (switch.group(1) or "").strip() or model, "cause": cause})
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
    head = RUN_HEAD.match(first)
    return newest, (at_epoch(head.group(1), head.group(2)) if head else None)


def run_log_lines(path):
    """The lines of a run log that name a model switch: its start, where the first switch sits, and its end, where
    a switch in the middle of a long run sits. A run's log is small enough to read whole, and the two ends are
    what a log too big for that keeps."""
    head = log_start(path, RUN_LOG_READ)
    try:
        bigger = os.path.getsize(path) > RUN_LOG_READ
    except OSError:
        bigger = False
    return head.splitlines() + (tail_text(path, RUN_LOG_READ_TAIL).splitlines() if bigger else [])


def model_fallback(directory, repo, card, role, default, model):
    """Why a run is on a model other than its profile's default, from the log that run wrote: the switches, each
    with its cause, and the log's own path for a reader who wants the rest."""
    path, start = run_log(directory, repo, card, role)
    steps = fallback_steps(run_log_lines(path), default, model, start) if path else []
    return {"default": default, "log": path, "steps": steps}


def slot_run(step, running, now, directory=FOREMAN, role="build"):
    """The slot's card from the foreman step its holder writes, and the profile and time of that card's run."""
    rows = [r for r in running if (r.get("repo"), r.get("card")) == (step["repo"], step["card"])
            and r.get("type") in ("agent", "script") and r.get("kind") not in crew_kinds()]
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
    if isinstance(step.get("modelReason"), str) and step["modelReason"]:
        out["modelReason"] = step["modelReason"]
    elif agent and out.get("model"):
        default, _ = profile_model(os.path.join(HERMES, "profiles", agent.get("name") or "", "config.yaml"))
        if default and default.split("/")[-1] == out["model"].split("/")[-1]:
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


def slot_stints(scratch):
    """The foreman's live build and review stints from `slots.json`, each {pid, role, repo, card}. A build stint
    whose builder is done (`builder-done-<pid>`) holds no slot while its verify gate runs (agent-stack#1028)."""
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
    the card it checks now, the batch, and the card's place in it. A file a run left behind, whose process is gone,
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
    return {k: step[k] for k in ("repo", "card", "step", "doing", "checks", "at", "since", "stepSince") if k in step}


def crew_read(running, steps=(), scratch=FOREMAN, pause_file=PAUSE_FILE, gh_file=GH_BACKOFF,
              waiting_file=WAITING_STEP):
    """The foreman's positions on this machine: each build and review slot free or held, from the foreman's stint
    table in `slots.json`, and whether `~/.hermes/runs-paused` stops the ticks. A build stint whose builder is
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
    build_slots = [slot for slot, role in CREW_SLOTS if role == "build"]
    for slot, stint in zip(build_slots, builds):
        assigned[slot] = stint
    review_slot = next((slot for slot, role in CREW_SLOTS if role == "review"), None)
    if review_slot and reviews:
        assigned[review_slot] = reviews[0]
    slots = []
    for slot, role in CREW_SLOTS:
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
        out["foreman"] = {**said, **({"now": now} if now else {})}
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
    for line in reversed(tail_text(log_path, 8192).splitlines()):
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
        return seconds(ps(["ps", "-o", "etime=", "-p", pid]) or "")
    except ValueError:
        return None


def hermes_gateway(now, home=HOME, pid=launchctl_pid, ps=read_command):
    """This machine's Hermes gateway: whether launchd runs `ai.hermes.gateway`, how long its process has been up, and
    how long ago its cron ticker last succeeded. None on a machine with no such job — no plist, and launchd does not know the label — which is a machine
    without Hermes, and the page draws no row for it. A job loaded with no PID is installed and not running, which is
    the row that matters. `now` is the snapshot's time, as every reader here takes it."""
    running = pid(HERMES_GATEWAY_LABEL)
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


BRIEFS_DIR = os.path.join(HERMES, "briefs")
BRIEF_KEYS = ("brief", "subject", "sent_at")
BRIEF_HEAD = 4096
BRIEF_MAX_BODY = 2_000_000


def brief_parts(text):
    """(front matter, body) of one brief file: the `key: value` lines between the first two `---` lines, and the
    Markdown under them. A file that opens with no front matter is all body, with no keys — an older brief, or a file
    someone wrote by hand, is read for what it is rather than dropped. A value is everything after the first colon, so
    a subject carrying one of its own is not cut short.
    """
    lines = (text or "").splitlines(keepends=True)
    if not lines or lines[0].strip() != "---":
        return ({}, text or "")
    for end, line in enumerate(lines[1:], start=1):
        if line.strip() != "---":
            continue
        meta = {}
        for row in lines[1:end]:
            key, colon, value = row.partition(":")
            if colon and key.strip() in BRIEF_KEYS:
                meta[key.strip()] = value.strip()
        return (meta, "".join(lines[end + 1 :]))
    return ({}, text or "")


def brief_open(path):
    """One brief file opened for reading, never through a symlink (collector#125): the folder is writable from a
    container, and a link there must not show Collector's reader any file it can read. O_NOFOLLOW makes the open
    itself refuse a link (OSError), so no check-then-open race is left. O_NONBLOCK and the regular-file check keep a
    FIFO named `x.md` from hanging the snapshot: anything that is not a plain file is OSError too.
    """
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise OSError(f"not a regular file: {path}")
    return os.fdopen(fd, errors="replace")


def briefs_read(directory=BRIEFS_DIR, head=BRIEF_HEAD):
    """One row per brief in the folder, oldest first: its file name, the brief's name, its subject and when it went
    out. The file name starts with the UTC stamp the writer saved it at, so sorting the names is sorting by time. A
    dot-file is one being written (the writer renames into place) and anything that is not `.md` is not a brief: both
    are skipped. No folder is no briefs rather than an error, as every other read here is without its file. This
    rides the machine snapshot, so it reads only the head of each file: the front matter is a few short lines.
    """
    rows = []
    try:
        names = sorted(os.listdir(directory))
    except OSError:
        return rows
    for name in names:
        if name.startswith(".") or not name.endswith(".md"):
            continue
        try:
            with brief_open(os.path.join(directory, name)) as f:
                text = f.read(head)
        except OSError:
            continue
        meta, _ = brief_parts(text)
        rows.append({"file": name, **{key: meta.get(key) for key in BRIEF_KEYS}})
    return rows


def brief_file(name, directory=BRIEFS_DIR, limit=BRIEF_MAX_BODY):
    """One brief read whole: its front matter, and the Markdown under it. None when the name is not a plain brief
    file name in this folder — a path, a dot-file, anything that is not `.md` — or the file is not there, which is a
    brief that has since been removed rather than an error. The body is capped: a brief is a few pages, and the page
    must not be handed a file of megabytes.
    """
    if not name or os.path.basename(name) != name or name.startswith(".") or not name.endswith(".md"):
        return None
    path = os.path.join(directory, name)
    if not os.path.isfile(path):
        return None
    try:
        with brief_open(path) as f:
            text = f.read(limit)
    except OSError:
        return None
    meta, body = brief_parts(text)
    return {"file": name, **{key: meta.get(key) for key in BRIEF_KEYS}, "body": body.strip()}


ARCH_REVIEWS_DIR = os.path.join(HERMES, "arch-reviews")
ARCH_REVIEW_REPO = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")
ARCH_REVIEW_MAX = 5_000_000


def arch_review_day(day):
    """True for a day written YYYY-MM-DD that exists on the calendar, the name a weekly report's file carries."""
    try:
        return datetime.strptime(day, "%Y-%m-%d").strftime("%Y-%m-%d") == day
    except (TypeError, ValueError):
        return False


def arch_review(repo, day, directory=ARCH_REVIEWS_DIR, limit=ARCH_REVIEW_MAX):
    """One week's architecture report of one repo, `<directory>/<repo>/<day>.html`, read whole (collector#566). None
    when the repo is not a plain repo name or the day is not a real day — so `..`, a path or a backslash never builds
    a path — or the file is not there. The file is opened the way a brief is, never through a symlink.
    """
    if not isinstance(repo, str) or not ARCH_REVIEW_REPO.fullmatch(repo) or not arch_review_day(day):
        return None
    try:
        with brief_open(os.path.join(directory, repo, f"{day}.html")) as f:
            return {"html": f.read(limit)}
    except OSError:
        return None


WATCH = CONFIG.get("watch") or []
WATCH_IDLE_S = 900
WATCH_SIGNALS = ("process", "session", "launchd", "log", "heartbeat")
WATCH_TOOLS = ("claude", "codex")


def ago_text(seconds):
    """A duration in the words a watch row reads it in: "20 s", "12 min", "4 h", "2 days"."""
    if seconds < 90:
        return f"{int(seconds)} s"
    if seconds < 3600:
        return f"{round(seconds / 60)} min"
    if seconds < 172800:
        return f"{round(seconds / 3600)} h"
    return f"{round(seconds / 86400)} days"


def watch_file_age(now, path):
    """How long ago a watched file was last written, in seconds: the epoch second the file itself holds when it
    holds one (a heartbeat its writer stamps), else its own mtime. None with no such file — the row says so rather
    than reading it as an age."""
    try:
        text = open(path).read(64).strip()
    except OSError:
        return None
    try:
        return max(0, int(now.timestamp() - float(text)))
    except ValueError:
        pass
    try:
        return max(0, int(now.timestamp() - os.path.getmtime(path)))
    except OSError:
        return None


def last_line(path):
    """A log's last non-blank line, trimmed: what an entry's `fail_on` is matched against, and what the row shows
    when that line is the failure. Reads the tail, so a log of megabytes is not read whole."""
    lines = [line.strip() for line in tail_text(path, 4096).splitlines() if line.strip()]
    return lines[-1][:200] if lines else ""


def watch_process(ps_out, needle, skip=()):
    """The pid of the first process whose command line carries `needle`, or None. `skip` holds the reader's own
    pid: the entries reach collect.py as its own argument, so a watched name would otherwise match the reader
    itself and read as a process that never stops."""
    for pid, _, command in process_lines(ps_out):
        if pid not in skip and needle in command:
            return pid
    return None


def watch_session(ps_out, tool, skip=()):
    """The pid of a running Claude Code or Codex session of that tool, or None. The same reader the Current work
    rows use, so Claude Code's own helper processes are not a session here either and a Codex shim and the binary
    under it stay one run."""
    for pid, _, command in process_lines(ps_out):
        if pid not in skip and tool_of(command) == tool:
            return pid
    return None


def launchd_job(label):
    """`launchctl list <label>`: (whether launchd knows the label, its output). launchd exits 113 for a label it
    does not know, and prints the job's own dictionary — a `"PID"` line and a `"LastExitStatus"` line among
    others — for one it does."""
    try:
        done = subprocess.run(["launchctl", "list", label], capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        return (False, "")
    return (done.returncode == 0, done.stdout)


def launchd_run(out):
    """(the PID launchd reports, the job's last exit status) out of a job's own dictionary, either one None when
    the job carries no such line. A job launchd has loaded but not started reports no PID."""
    pid = re.search(r'"PID"\s*=\s*(\d+)\s*;', out or "")
    code = re.search(r'"LastExitStatus"\s*=\s*(-?\d+)\s*;', out or "")
    return (pid.group(1) if pid else None, code.group(1) if code else None)


def launchd_code(status):
    """A launchd exit status as a person reads it: launchd reports the raw wait status, so the live Collector job
    that a kickstart ended with SIGTERM reads 36608 there and one that exited 1 reads 256. A status above 255 is
    the exit code shifted up, so it is divided back; anything else is already the code. None for no status at all,
    which is a job that has never run rather than one that failed."""
    try:
        code = int(status)
    except (TypeError, ValueError):
        return None
    return str(code >> 8) if code > 255 else str(code)


def watch_row(entry, now, ps_out="", jobs=None, self_pid=None):
    """One watched agent's row: what the entry's own signal says about it now.

    `state` is `busy` while the signal is alive (a process or a session running, a launchd job with a PID), `ok`
    when nothing is wrong and nothing is running (a launchd job whose last run worked, a log or a heartbeat written
    inside `idle_after`), `idle` when there is nothing there — no process, no session, no file, or a file older
    than `idle_after` — and `failed` for a launchd job whose last run exited non-zero (an `ok_exits` entry for that
    label still means success) or a log whose last line carries `fail_on`. An entry Collector cannot read is
    `unknown`, which the page says rather than dropping the setting silently.

    `detail` completes the warning's own words, `<name> on <machine>: <detail>`.
    """
    name = str(entry.get("name") or "a watched agent")
    signal = next((k for k in WATCH_SIGNALS if entry.get(k)), None)
    row = {"name": name, "signal": signal, "state": "unknown", "detail": ""}
    if signal is None:
        row["detail"] = f"no signal Collector reads ({', '.join(WATCH_SIGNALS)})"
        return row
    skip = {str(self_pid)} if self_pid else set()
    if signal == "process":
        pid = watch_process(ps_out, str(entry["process"]), skip)
        row.update(state="busy" if pid else "idle", detail=f"running as pid {pid}" if pid else "not running")
        return row
    if signal == "session":
        tool = str(entry["session"])
        if tool not in WATCH_TOOLS:
            row.update(state="unknown", detail=f"session must be one of {', '.join(WATCH_TOOLS)}, not {tool}")
            return row
        pid = watch_session(ps_out, tool, skip)
        row.update(state="busy" if pid else "idle",
                   detail=f"{TOOL_NAMES[tool]} running as pid {pid}" if pid else f"no {TOOL_NAMES[tool]} session")
        return row
    if signal == "launchd":
        label = str(entry["launchd"])
        known, out = launchd_job(label) if jobs is None else jobs(label)
        if not known:
            row.update(state="failed", detail=f"launchd has no {label} on this machine")
            return row
        pid, code = launchd_run(out)
        code = launchd_code(code)
        if pid:
            row.update(state="busy", detail=f"running as pid {pid}")
        elif code not in (None, "0") and code not in (OK_EXITS.get(label) or {}):
            row.update(state="failed", detail=f"last run exit {code}")
        else:
            row.update(state="ok", detail=f"last run exit {code or '0'}")
        return row
    limit = entry.get("idle_after", WATCH_IDLE_S)
    if isinstance(limit, bool) or not isinstance(limit, (int, float)) or not limit > 0:
        row.update(state="unknown", detail=f"idle_after must be a positive number of seconds, not {json.dumps(limit)}")
        return row
    path = os.path.expanduser(str(entry[signal]))
    age = watch_file_age(now, path)
    if age is None:
        row.update(state="idle", detail=f"no {signal} file at {path}")
        return row
    if signal == "log" and entry.get("fail_on"):
        line = last_line(path)
        if str(entry["fail_on"]).lower() in line.lower():
            row.update(state="failed", detail=f"its log ends with {line!r}")
            return row
    if age > limit:
        row.update(state="idle", detail=f"nothing written for {ago_text(age)}")
    else:
        row.update(state="ok", detail=f"written {ago_text(age)} ago")
    return row


def watch_rows(now, entries=None, ps_out=None, jobs=None, self_pid=None):
    """One row per watched agent (collector#54), from the entries config.json gave this machine. Nothing
    configured is no rows at all, so a machine watching nothing new reads exactly as it did.

    `ps_out` and `jobs` are the two reads a caller can hand in (a test does); left out, this machine is read: one
    `ps` for its processes, and `launchctl list <label>` once per launchd entry.
    """
    entries = WATCH if entries is None else entries
    if not isinstance(entries, list):
        return [{"name": "watch", "signal": None, "state": "unknown",
                 "detail": "config.json's watch is not a list of entries"}]
    if ps_out is None:
        ps_out = read_command(["ps", "-axo", "pid=,etime=,command="]) or ""
    self_pid = os.getpid() if self_pid is None else self_pid
    return [watch_row(e, now, ps_out=ps_out, jobs=jobs, self_pid=self_pid) if isinstance(e, dict)
            else {"name": "watch", "signal": None, "state": "unknown",
                  "detail": f"a watch entry must be an object, not {json.dumps(e)}"}
            for e in entries]


NOTICES = os.path.join(".hermes", "notices")
NOTICE_KEEP_S = 21 * 86400
NOTICE_TAIL = 64 * 1024
NOTICE_SCHEMES = ("http://", "https://")
PAGE_SCHEME = "#/"


def iso_epoch(at):
    """The epoch second an ISO `at` names, or None when it is missing or unreadable."""
    try:
        return datetime.fromisoformat(str(at).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return None


def notice_resolved(entry, later):
    """A sign-in line resolves every notice before it for the same machine and provider."""
    if not entry.get("machine") or not entry.get("provider"):
        return False
    return any(isinstance(e, dict) and e.get("resolved") and e.get("machine") == entry["machine"]
               and e.get("provider") == entry["provider"] for e in later)


def notices_rows(now, home=HOME, keep_s=NOTICE_KEEP_S):
    """One row per notice line under `<home>/.hermes/notices/*.jsonl` (collector#82), oldest first.

    Nothing here is another job's failure: a file that is not there, a line that is not JSON, a line that is not an
    object, a line with no `text` and a line older than `keep_s` are each skipped, so one bad file cannot take a
    machine's whole read down. A line with no readable `at` is kept — a job that wrote one meant it.
    """
    rows = []
    for path in sorted(glob.glob(os.path.join(home, NOTICES, "*.jsonl"))):
        entries = []
        for line in tail_text(path, NOTICE_TAIL).splitlines():
            try:
                entries.append(json.loads(line))
            except ValueError:
                continue
        for i, entry in enumerate(entries):
            if not isinstance(entry, dict) or not str(entry.get("text") or "").strip():
                continue
            if notice_resolved(entry, entries[i + 1:]):
                continue
            at = iso_epoch(entry.get("at"))
            if at is not None and now.timestamp() - at > keep_s:
                continue
            href = str(entry["href"]) if entry.get("href") else ""
            if not (href.lower().startswith(NOTICE_SCHEMES) or href.startswith(PAGE_SCHEME)):
                href = None
            row = {
                "key": str(entry.get("key") or entry["text"]),
                "level": str(entry.get("level") or "info"),
                "text": str(entry["text"]),
                "href": href,
                "at": at,
            }
            if entry.get("machine") and entry.get("provider"):
                row["login"] = {"machine": str(entry["machine"]), "provider": str(entry["provider"])}
            rows.append(row)
    return sorted(rows, key=lambda r: r["at"] or 0)


INBOX = os.path.join(".hermes", "inbox")
INBOX_TAIL = 512 * 1024
INBOX_SCHEMES = ("http://", "https://")
OWNER = (os.environ.get("COLLECTOR_OWNER") or "owner").strip().lower() or "owner"


def inbox_id(entry):
    """The row's own identity: the `id` its writer set, else a digest of the line's own facts.

    Handled is kept per id, so a line the writer gave no id still reads as the same row every time the machine is
    read. A writer's own id wins, since it is the writer that knows one message from another.
    """
    given = str(entry.get("id") or "").strip()
    if given:
        return given
    seed = "\x1f".join(str(entry.get(key) or "") for key in ("at", "source", "text"))
    return hashlib.sha1(seed.encode("utf-8")).hexdigest()[:16]


def inbox_to(entry):
    """The name a message line is addressed to (collector#577).

    A line's own `to` is who it is for: a sender that writes a lane's name is talking to that lane, and the page
    keeps the line as the agents' log. A line with no `to`, and every line written before this field existed, was
    meant for the owner.
    """
    to = entry.get("to")
    return to.strip() if isinstance(to, str) and to.strip() else OWNER


def inbox_rows(home=HOME, tail=INBOX_TAIL):
    """One row per message line under `<home>/.hermes/inbox/*.jsonl` (collector#250), oldest first.

    Every message Hermes or a job sends the owner on Signal is one line here, and the page shows one row per line until
    it is Handled. Nothing here is another job's failure: a file that is not there, a line that is not JSON, a line
    that is not an object and a line with no `text` are each skipped, so one bad file cannot take a machine's whole
    read down. A line with no readable `at` is kept — a job that wrote one meant it — and sorts as the oldest.
    """
    rows = []
    for path in sorted(glob.glob(os.path.join(home, INBOX, "*.jsonl"))):
        for line in tail_text(path, tail).splitlines():
            try:
                entry = json.loads(line)
            except ValueError:
                continue
            if not isinstance(entry, dict) or not str(entry.get("text") or "").strip():
                continue
            href = str(entry["href"]) if entry.get("href") else ""
            if not href.lower().startswith(INBOX_SCHEMES):
                href = None
            rows.append({
                "id": inbox_id(entry),
                "source": str(entry.get("source") or ""),
                "to": inbox_to(entry),
                "text": str(entry["text"]),
                "href": href,
                "at": iso_epoch(entry.get("at")),
            })
    return sorted(rows, key=lambda r: r["at"] or 0)


def main():
    if len(sys.argv) > 2 and sys.argv[2] == "brief":
        print(json.dumps(brief_file(sys.argv[3] if len(sys.argv) > 3 else "")))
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
    tailnet = tailscale_state()
    running = running_agents()
    print(json.dumps({
        "host": socket.gethostname(),
        "tz": time.strftime("%Z"),
        "now": now.isoformat(),
        "jobs": tailnet_reasons((hermes_jobs(now) if HERMES_ON else [])
                               + scheduled_jobs(now) + systemd_jobs(now)
                               + docker_jobs(now), tailnet),
        "tailscale": tailnet,
        "hermes_gateway": hermes_gateway(now) if HERMES_ON else None,
        "briefs": briefs_read(),
        "network": network_read(),
        "watch": watch_rows(now),
        "notices": notices_rows(now),
        "inbox": inbox_rows(),
        "running": running,
        "crew": crew_read(running, work_steps()) if CREW_ON else None,
        "host_broken": host_broken(),
        "stuck_reviews": stuck_reviews(),
        "pull_deploys": pull_deploys(),
        "profiles": hermes_profiles() if HERMES_ON else [],
        "disk": disk_read(),
    }))


if __name__ == "__main__":
    main()
