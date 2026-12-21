"""The briefs folder: one row per brief a cron job emailed and saved, and one brief read whole."""

import os

from readers import plain

BRIEFS_DIR = os.path.join(os.path.expanduser("~"), ".hermes", "briefs")
BRIEF_KEYS = ("brief", "subject", "sent_at")
BRIEF_HEAD = 4096
BRIEF_MAX_BODY = 2_000_000


def parts(text):
    """(front matter, body) of one brief file: the `key: value` lines between the first two `---` lines, and the
    Markdown under them. A file that opens with no front matter is all body, with no keys — an older brief, or a file
    written by hand, is read for what it is rather than dropped. A value is everything after the first colon, so a
    subject carrying one of its own is not cut short.
    """
    lines = (text or "").splitlines(keepends=True)
    if not lines or lines[0].strip() != "---":
        return {}, text or ""
    for end, line in enumerate(lines[1:], start=1):
        if line.strip() != "---":
            continue
        meta = {}
        for row in lines[1:end]:
            key, colon, value = row.partition(":")
            if colon and key.strip() in BRIEF_KEYS:
                meta[key.strip()] = value.strip()
        return meta, "".join(lines[end + 1 :])
    return {}, text or ""


def read(directory=BRIEFS_DIR, head=BRIEF_HEAD):
    """One row per brief in the folder, oldest first: its file name, the brief's name, its subject and when it went
    out, and why the folder could not be read. The file name starts with the UTC stamp the writer saved it at, so
    sorting the names is sorting by time. A dot-file is one being written (the writer renames into place) and anything
    that is not `.md` is not a brief: both are skipped. No folder is no briefs rather than an error, as every other
    read here is without its file. This rides the machine snapshot, so it reads only the head of each file: the front
    matter is a few short lines.
    """
    rows = []
    try:
        names = sorted(os.listdir(directory))
    except FileNotFoundError:
        return rows, None
    except OSError as error:
        return rows, f"the briefs folder could not be listed: {error.strerror}"
    for name in names:
        if name.startswith(".") or not name.endswith(".md"):
            continue
        handle, _ = plain.open_text(os.path.join(directory, name))
        if handle is None:
            continue
        with handle as f:
            text = f.read(head)
        meta, _ = parts(text)
        rows.append({"file": name, **{key: meta.get(key) for key in BRIEF_KEYS}})
    return rows, None


def read_one(name, directory=BRIEFS_DIR, limit=BRIEF_MAX_BODY):
    """One brief read whole — its front matter, the Markdown under it, and why it could not be read — as
    `(brief, reason)`. None when the name is not a plain brief file name in this folder (a path, a dot-file, anything
    that is not `.md`) or the file is not there, which is a brief that has since been removed rather than an error.
    The body is capped: a brief is a few pages, and the page must not be handed a file of megabytes.
    """
    if not name or os.path.basename(name) != name or name.startswith(".") or not name.endswith(".md"):
        return None, None
    path = os.path.join(directory, name)
    if not os.path.isfile(path):
        return None, None
    handle, reason = plain.open_text(path)
    if handle is None:
        return None, reason
    with handle as f:
        text = f.read(limit)
    meta, body = parts(text)
    return {"file": name, **{key: meta.get(key) for key in BRIEF_KEYS}, "body": body.strip()}, None
