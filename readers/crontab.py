"""`crontab -l` output as job rows, with the cron field and schedule readers it needs."""

import hashlib
import os
import re
from datetime import datetime, timedelta

MONTHS = {n: i + 1 for i, n in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}
DAYS = {n: i for i, n in enumerate("sun mon tue wed thu fri sat".split())}
MACROS = {
    "@yearly": "0 0 1 1 *",
    "@annually": "0 0 1 1 *",
    "@monthly": "0 0 1 * *",
    "@weekly": "0 0 * * 0",
    "@daily": "0 0 * * *",
    "@midnight": "0 0 * * *",
    "@hourly": "0 * * * *",
}


def numbers(field, low, high, names=None):
    """One cron field -> the numbers it matches, sorted. Reads *, */n, a-b, a-b/n, a,b, and a name where the
    field takes one. Raises ValueError on a field that is not a cron field, so a line that is not a crontab
    line is not shown as a job."""

    def one(text):
        text = text.strip().lower()
        if names and text[:3] in names:
            return names[text[:3]]
        return int(text)

    out = set()
    for part in field.split(","):
        step = 1
        if "/" in part:
            part, _, by = part.partition("/")
            step = int(by)
            if step < 1:
                raise ValueError(by)
        if part in ("*", "?"):
            first, last = low, high
        elif "-" in part:
            first, _, second = part.partition("-")
            first, last = one(first), one(second)
        else:
            first = last = one(part)
        out.update(range(first, last + 1, step))
    return sorted(n for n in out if low <= n <= high)


def next_run(expr, now):
    """The next time five-field cron text runs, after `now`, in `now`'s own zone, or None when it does not run
    again within a year (@reboot never comes back). Raises ValueError on text that is not a schedule."""
    f = expr.split()
    if len(f) != 5:
        raise ValueError(expr)
    minutes = numbers(f[0], 0, 59)
    hours = numbers(f[1], 0, 23)
    days = numbers(f[2], 1, 31)
    months = numbers(f[3], 1, 12, MONTHS)
    dows = sorted({n % 7 for n in numbers(f[4], 0, 7, DAYS)})
    if not (minutes and hours and days and months and dows):
        return None
    every_day, every_dow = f[2].strip() == "*", f[4].strip() == "*"
    start = now.date()
    for i in range(400):
        day = start + timedelta(days=i)
        if day.month not in months:
            continue
        dow = (day.weekday() + 1) % 7
        if every_day and every_dow:
            pass
        elif every_day:
            if dow not in dows:
                continue
        elif every_dow:
            if day.day not in days:
                continue
        elif day.day not in days and dow not in dows:
            continue
        for hour in hours:
            for minute in minutes:
                at = datetime(day.year, day.month, day.day, hour, minute, tzinfo=now.tzinfo)
                if at > now:
                    return at
    return None


def command_script(command):
    """The script a cron line runs, for the "What it does" column and the one-script-two-jobs warning: the
    basename of the first word naming a script file, else of its first path-shaped word, else "". A line that
    changes folder first (`cd /srv/app && ./deploy.sh`) still names the script it runs."""
    words = re.findall(r"(?<![\w:>/])((?:~/|/|\./)[^\s;&|<>\"']*)", command)
    scripts = [w for w in words if w.endswith((".sh", ".py", ".rb", ".js", ".pl", ".bash"))]
    for word in scripts or words:
        base = os.path.basename(word.rstrip("/"))
        if base:
            return base
    return ""


def read(text, now):
    """`crontab -l` output -> one job row per line, and why no row was read. Blank lines, comments and NAME=value
    settings are not jobs, and neither is a line whose fields are not a schedule. A crontab records nothing about a
    run, so its rows carry no history instead of a guessed result."""
    jobs = []
    for line in (text or "").splitlines():
        line = " ".join(line.split())
        if not line or line.startswith("#") or re.match(r"^[A-Za-z_][A-Za-z0-9_]*\s*=", line):
            continue
        if line.startswith("@"):
            macro, _, command = line.partition(" ")
            expr = MACROS.get(macro.lower())
            if not command or (expr is None and macro.lower() != "@reboot"):
                continue
            schedule, raw = (expr or "@reboot"), macro
        else:
            f = line.split(" ", 5)
            if len(f) < 6:
                continue
            schedule = raw = " ".join(f[:5])
            command = f[5]
        try:
            nxt = next_run(schedule, now) if schedule != "@reboot" else None
        except ValueError:
            continue
        jobs.append({
            "scheduler": "cron",
            "id": "cron-" + hashlib.sha1(line.encode()).hexdigest()[:12],
            "name": command[:60],
            "schedule": schedule,
            "schedule_raw": raw,
            "state": None,
            "enabled": True,
            "script": command_script(command),
            "agent": False,
            "last_run_at": None,
            "last_status": None,
            "last_error": "",
            "next_run_at": nxt.isoformat() if nxt else None,
            "failure_streak": 0,
            "runs_1h": None,
            "runs_24h": None,
            "fails_24h": None,
            "history": False,
            "command": command,
            "runs": [],
        })
    if not jobs:
        return [], "no cron line in this crontab"
    return jobs, None
