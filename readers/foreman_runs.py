"""The foreman's folder: the runs one profile wrote there, and the foreman's own lines about their cards."""

import json
import os
import re
from datetime import datetime

RUN_FILE = re.compile(r"^(?:build|review|split)-(.+?)-(\d+)-(\d{6}|\d{8}-\d{6})\.log$")
RUN_HEAD = re.compile(r"^# (\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) (\S+) in ")
FOREMAN_TICK = re.compile(r"^=== tick (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) ===\s*$")
FOREMAN_REF = re.compile(r"^(?:build|review|regate|merge|split) ([\w.-]+)#(\d+)\b")
FOREMAN_LOG_MAX = 64 * 1024 * 1024
RUN_LOG_HEAD = 2000
RUN_LOG_TAIL = 40000
RUNS = 20
NO_PROFILE = "no profile was named"
NO_FOLDER = "the foreman's folder could not be read: {}"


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
        with open(path, "rb") as f:
            f.seek(max(0, os.path.getsize(path) - tail))
            last = f.read().decode(errors="ignore")
    except OSError:
        return ""
    return first + "\n\n… the middle of this log was left out\n\n" + last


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


def read(profile, directory, limit=RUNS):
    """The newest runs one profile wrote on this machine, newest first: the `<kind>-<repo>-<card>-<stamp>.log`
    files in the foreman's folder whose first line names that profile. The first line carries the start
    (`# <date> <time> <profile> in <path>`), the file's own modification time is the end, and each row keeps the
    run's text so the page can read the agent's report and its `RESULT:` line. With them go the lines
    `foreman.log` wrote about those runs' cards, each with the tick it sits under (the function above). No folder
    is no runs rather than an error: a machine that never ran a foreman has none.
    """
    if not profile:
        return {"runs": [], "lines": []}, NO_PROFILE
    if not directory:
        return {"runs": [], "lines": []}, None
    try:
        names = [n for n in os.listdir(directory) if n.endswith(".log")]
    except FileNotFoundError:
        return {"runs": [], "lines": []}, None
    except OSError as error:
        return {"runs": [], "lines": []}, NO_FOLDER.format(error.strerror)
    found = []
    for name in names:
        path = os.path.join(directory, name)
        try:
            found.append((path, os.path.getmtime(path)))
        except OSError:
            continue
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
    return {"runs": runs, "lines": foreman_lines(directory, runs)}, None
