"""One week's architecture report of one repo, read out of `<directory>/<repo>/<day>.html`."""

import os
import re
from datetime import datetime

from readers.plain import open_text

REPO = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")
MAX = 5_000_000


def day_ok(day):
    """True for a day written YYYY-MM-DD that exists on the calendar, the name a weekly report's file carries."""
    try:
        return datetime.strptime(day, "%Y-%m-%d").strftime("%Y-%m-%d") == day
    except (TypeError, ValueError):
        return False


def read(repo, day, directory, limit=MAX):
    """One week's architecture report of one repo, read whole (collector#566): `(value, reason)`.

    None when the repo is not a plain repo name or the day is not a real day — so `..`, a path or a backslash never
    builds a path — or the file is not there. The file is opened the way a brief is, never through a symlink.
    """
    if not isinstance(repo, str) or not REPO.fullmatch(repo) or not day_ok(day):
        return None, "not a repo name and a day of the month"
    handle, reason = open_text(os.path.join(directory, repo, f"{day}.html"))
    if handle is None:
        return None, reason
    with handle:
        return {"html": handle.read(limit)}, None
