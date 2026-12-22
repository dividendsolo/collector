"""The watched agents: what each `watch` entry's own signal says about it right now.

Every read here is over something a machine already gave: one `ps -axo pid=,etime=,command=` for its processes, the
`launchctl list <label>` read handed in as `jobs`, and the watched files under `home`. So no function here runs a
command, and a case on a machine's own output is tested without a host, a launchd job or a file of its own.
"""

import json
import os
import re

from readers import tools

WATCH_IDLE_S = 900
WATCH_SIGNALS = ("process", "session", "launchd", "log", "heartbeat")
WATCH_TOOLS = ("claude", "codex")
LOG_TAIL = 4096
DETAIL_CHARS = 200


def ago_text(seconds):
    """A duration in the words a watch row reads it in: "20 s", "12 min", "4 h", "2 days"."""
    if seconds < 90:
        return f"{int(seconds)} s"
    if seconds < 3600:
        return f"{round(seconds / 60)} min"
    if seconds < 172800:
        return f"{round(seconds / 3600)} h"
    return f"{round(seconds / 86400)} days"


def home_of(home):
    """The home an entry's `~/...` path starts in, when the caller names none."""
    return os.path.expanduser("~") if not home else home


def file_path(home, named):
    """A watched file's own path: a `~/...` entry path starts at the home the caller names, so a case reads a folder
    of its own, and anything else with a `~` expands as it did."""
    if named == "~":
        return home_of(home)
    if named.startswith("~/"):
        return os.path.join(home_of(home), named[2:])
    return os.path.expanduser(named)


def watch_file_age(now, path):
    """How long ago a watched file was last written, in seconds: the epoch second the file itself holds when it
    holds one (a heartbeat its writer stamps), else its own mtime. None with no such file — the row says so rather
    than reading it as an age."""
    try:
        with open(path) as handle:
            text = handle.read(64).strip()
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
    lines = [line.strip() for line in tools.tail_text(path, LOG_TAIL).splitlines() if line.strip()]
    return lines[-1][:DETAIL_CHARS] if lines else ""


def watch_process(ps_out, needle, skip=()):
    """The pid of the first process whose command line carries `needle`, or None. `skip` holds the reader's own
    pid: the entries reach collect.py as its own argument, so a watched name would otherwise match the reader
    itself and read as a process that never stops."""
    for pid, _, command in tools.process_lines(ps_out):
        if pid not in skip and needle in command:
            return pid
    return None


def watch_session(ps_out, tool, skip=()):
    """The pid of a running Claude Code or Codex session of that tool, or None. The same reader the Current work
    rows use, so Claude Code's own helper processes are not a session here either and a Codex shim and the binary
    under it stay one run."""
    for pid, _, command in tools.process_lines(ps_out):
        if pid not in skip and tools.tool_of(command) == tool:
            return pid
    return None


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


def job_reader(jobs):
    """`launchctl list <label>` -> (whether launchd knows the label, its output): the callable a machine hands in, or
    the label -> {"ok", "out"} table a case sends, where a label the table leaves out is one launchd does not know —
    the exit 113 a real read gets."""
    if callable(jobs):
        return jobs

    def listed(label):
        spec = (jobs or {}).get(label)
        return (False, "") if spec is None else (spec.get("ok", True), spec.get("out", ""))

    return listed


def unread_row(name, detail):
    """A row for a setting Collector cannot read: the state the page shows for it, with the words it shows."""
    return {"name": name, "signal": None, "state": "unknown", "detail": detail}


def watch_row(entry, now, ps_out="", jobs=None, self_pid=None, home=None, ok_exits=None):
    """One watched agent's row: what the entry's own signal says about it now.

    `state` is `busy` while the signal is alive (a process or a session running, a launchd job with a PID), `ok`
    when nothing is wrong and nothing is running (a launchd job whose last run worked, a log or a heartbeat written
    inside `idle_after`), `idle` when there is nothing there — no process, no session, no file, or a file older
    than `idle_after` — and `failed` for a launchd job whose last run exited non-zero (an `ok_exits` entry for that
    label still means success) or a log whose last line carries `fail_on`. An entry Collector cannot read is
    `unknown`, which the page says rather than dropping the setting silently.

    `detail` completes the warning's own words, `<name> on <machine>: <detail>`.
    """
    ok_exits = ok_exits or {}
    name = str(entry.get("name") or "a watched agent")
    signal = next((k for k in WATCH_SIGNALS if entry.get(k)), None)
    row = unread_row(name, "")
    row["signal"] = signal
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
                   detail=f"{tools.TOOL_NAMES[tool]} running as pid {pid}" if pid
                   else f"no {tools.TOOL_NAMES[tool]} session")
        return row
    if signal == "launchd":
        label = str(entry["launchd"])
        known, out = job_reader(jobs)(label)
        if not known:
            row.update(state="failed", detail=f"launchd has no {label} on this machine")
            return row
        pid, code = launchd_run(out)
        code = launchd_code(code)
        if pid:
            row.update(state="busy", detail=f"running as pid {pid}")
        elif code not in (None, "0") and code not in (ok_exits.get(label) or {}):
            row.update(state="failed", detail=f"last run exit {code}")
        else:
            row.update(state="ok", detail=f"last run exit {code or '0'}")
        return row
    limit = entry.get("idle_after", WATCH_IDLE_S)
    if isinstance(limit, bool) or not isinstance(limit, (int, float)) or not limit > 0:
        row.update(state="unknown", detail=f"idle_after must be a positive number of seconds, not {json.dumps(limit)}")
        return row
    path = file_path(home, str(entry[signal]))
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


def read(entries, now, ps_out="", jobs=None, self_pid=None, home=None, ok_exits=None):
    """One row per watched agent (collector#54), from the entries config.json gave this machine, and why no row was
    read. Nothing configured is no rows at all, so a machine watching nothing new reads exactly as it did. An entry
    that is not an object is its own row, so a setting Collector cannot read is said and never dropped.

    `ps_out` and `jobs` are the two reads a caller hands in — the machine's `ps` output, and `launchctl list <label>`
    as a callable or a label -> {"ok", "out"} table — and `home` is where a `~/...` entry path starts. Left out, no
    process, no session and no launchd job is found.
    """
    if not isinstance(entries, list):
        return ([unread_row("watch", "config.json's watch is not a list of entries")],
                "config.json's watch is not a list of entries")
    rows = []
    for entry in entries:
        if isinstance(entry, dict):
            rows.append(watch_row(entry, now, ps_out=ps_out, jobs=jobs, self_pid=self_pid, home=home,
                                  ok_exits=ok_exits))
        else:
            rows.append(unread_row("watch", f"a watch entry must be an object, not {json.dumps(entry)}"))
    return rows, None
