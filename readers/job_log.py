"""Why a failed job failed: the newest run output Hermes saved for it, or the log its own script writes."""

import os
import re

JOB_OUTPUT_LINES = 40
JOB_OUTPUT_CHARS = 4000
LOG_TOKEN = re.compile(r"[^\s\"'`;|&<>]+\.log\b")
EXIT_CODE = re.compile(r"^script exited with code \d+$", re.I)
OUTPUT_LABEL = re.compile(r"^(?:stdout|stderr):$", re.I)
RUN_HEADER = re.compile(
    r"^=====\s+\S.*\s+(?:\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?|\d{2}:\d{2}(?::\d{2})?)\b"
)
TAIL_BYTES = 65536


def tail_text(path):
    """The last bytes of a file: a wrapper's log runs long, and its newest lines say what is true now."""
    try:
        with open(path, "rb") as f:
            f.seek(max(0, os.path.getsize(path) - TAIL_BYTES))
            return f.read().decode(errors="ignore")
    except OSError:
        return ""


def newest_run(lines):
    """The newest run in a wrapper's log: after the last `===== <name> <time>` run header when one is there, else when
    the tail's last line appears earlier too, that earlier run ends there and the newest one starts after it. One run's
    log, or two runs that close differently, keeps every line."""
    if not lines:
        return lines
    starts = [at for at, line in enumerate(lines) if RUN_HEADER.match(line)]
    if starts:
        return lines[starts[-1] + 1 :]
    last = lines[-1]
    earlier = [at for at, line in enumerate(lines[:-1]) if line == last]
    return lines[earlier[-1] + 1 :] if earlier else lines


def log_tail(path):
    """The last lines a run output or a log holds, without the document lines Hermes writes above and around them:
    the run header, and the exit code and `stderr:`/`stdout:` labels it adds to a failed script's text."""
    lines = [line.strip() for line in tail_text(path).splitlines()]
    kept = [
        line
        for line in lines
        if line
        and not line.startswith(("#", "**", "---"))
        and not EXIT_CODE.match(line)
        and not OUTPUT_LABEL.match(line)
    ]
    return "\n".join(newest_run(kept)[-JOB_OUTPUT_LINES:])[-JOB_OUTPUT_CHARS:]


def user_home(home):
    """The user home a job's script runs under: the folder that holds the job's Hermes home, for `~/.hermes` and for a
    profile kept under it, so a script's `$HOME/.hermes/logs/x.log` resolves the way the job wrote it."""
    at = os.path.normpath(home)
    while at != os.path.dirname(at):
        if os.path.basename(at) == ".hermes":
            return os.path.dirname(at)
        at = os.path.dirname(at)
    return os.path.expanduser("~")


def script_log(body, home):
    """The log file a job's script writes, when the script names one that exists: the first `.log` path it writes
    (`$HOME/.hermes/logs/oss-release.log` and the like), since a wrapper script sends its whole output there. A
    token's `~` and `$HOME` resolve under the home the job's script runs as, never the reader's own."""
    root = user_home(home)
    for token in LOG_TOKEN.findall(body or ""):
        token = token.rsplit(":-", 1)[-1].rstrip("}")
        path = token.replace("${HOME}", root).replace("$HOME", root)
        if path == "~" or path.startswith("~" + os.sep):
            path = root + path[1:]
        if os.path.isabs(path) and os.path.isfile(path):
            return path
    return None


def read(home, job, body):
    """Why a failed run failed, as the job itself wrote it: the newest run output Hermes saved for the job, else the
    log its script writes. Answers the file it read, the last lines the file holds, and why it read nothing."""
    folder = os.path.join(home, "cron", "output", str(job.get("id") or ""))
    try:
        saved = sorted(n for n in os.listdir(folder) if n.endswith(".md"))
    except OSError:
        saved = []
    output = os.path.join(folder, saved[-1]) if saved else None
    text = log_tail(output) if output else ""
    if text and not all(EXIT_CODE.match(line) for line in text.splitlines()):
        return {"log": output, "last_output": text}, None
    own = script_log(body, home)
    if own:
        return {"log": own, "last_output": log_tail(own)}, None
    if output:
        return {"log": output}, None
    return {}, "the job left no run output, and its script names no log"
