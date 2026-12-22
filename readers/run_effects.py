"""What a run did to the world: the cards, emails, commits and files its own tool calls name."""

import json
import os
import re
import shlex
import sqlite3
from contextlib import closing, contextmanager
from datetime import datetime

from readers.hermes_db import open_read

EFFECTS = 50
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
    """A written path, or None when the file lands inside the run's own workspace or under its profile home
    (scratch included). A write under that home's `profiles/` belongs to another profile. A cwd of the user's home
    or `/` is no workspace: every path would sit inside it."""
    if not path:
        return None
    full = os.path.normpath(os.path.expanduser(path))
    if not os.path.isabs(full) and cwd:
        full = os.path.normpath(os.path.join(cwd, full))
    if cwd and os.path.normpath(cwd) not in (os.path.normpath(os.path.expanduser("~")), os.sep) and inside(full, cwd):
        return None
    if home and inside(full, home) and not inside(full, os.path.join(home, "profiles")):
        return None
    return full


def dedupe(items, limit):
    """The first `limit` items that differ: a repeated card action, email, commit or path is one effect."""
    seen, keep = set(), []
    for item in items:
        key = tuple(sorted(item.items())) if isinstance(item, dict) else item
        if key not in seen:
            seen.add(key)
            keep.append(item)
    return keep[:limit]


def read(calls, cwd, home, limit=EFFECTS):
    """The effects one session had outside itself, read from its `tool_calls` texts in order: {cards, emails,
    commits, files}. Each list drops a repeat and stops at `limit` rows. A text that is not JSON, or a call that is
    not an object, is skipped: the reason stays None because an unreadable call simply names no effect."""
    cards, emails, commits, files = [], [], [], []
    for raw in calls or []:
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
                path = file_effect(args.get("path") or args.get("file_path"), cwd, home)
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
    return {"cards": dedupe(cards, limit), "emails": dedupe(emails, limit),
            "commits": dedupe(commits, limit), "files": dedupe(files, limit)}, None


def first_user_message(con, session_id):
    row = con.execute("select content from messages where session_id = ? and role = 'user' "
                      "order by timestamp, id limit 1", (session_id,)).fetchone()
    return row[0] if row else None


def shown_path(path):
    """A path the page shows: `~/.hermes/...` for anything under a Hermes home, whatever this user's home is."""
    at = path.find(os.sep + ".hermes" + os.sep)
    return "~" + path[at:] if at != -1 else path


@contextmanager
def state_read(state_db, con=None):
    """The open read of state.db a caller already holds, or one of its own, closed after."""
    if con is not None:
        yield con
        return
    with closing(open_read(state_db)) as own:
        yield own


def matched_session(state_db, job_id, at, finished=None, prompt=None, con=None):
    """The id of the cron session an execution ran, or None when no single session is clearly its own.

    An older Hermes names the session `cron_<job_id>_*`, matched by start time (within ten minutes). A current one
    names it `cron` with `started_at` inside the run: when `prompt` is given (the job runs an agent), the one whose
    first user message holds the prompt. Two sessions that both match give None, since a wrong one is worse.
    """
    if not (state_db and job_id and at and os.path.exists(state_db)):
        return None
    try:
        started = datetime.fromisoformat(at).timestamp()
        ended = datetime.fromisoformat(finished).timestamp() if finished else None
    except (TypeError, ValueError):
        return None
    try:
        with state_read(state_db, con) as con:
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


def session_effects(state_db, session_id, con=None):
    """What one finished run changed: the cards, emails, commits and files its tool calls name, `(value, reason)`.

    This opens the session's own row in state.db and hands `read` the tool calls it holds, so a run with no row, no
    calls or no readable state.db carries four empty lists and the reason says which.
    """
    empty = {"cards": [], "emails": [], "commits": [], "files": []}
    if not os.path.exists(state_db):
        return empty, "no state.db on this machine"
    try:
        with state_read(state_db, con) as con:
            row = con.execute("select cwd from sessions where id = ?", (session_id,)).fetchone()
            cwd = row[0] if row else None
            calls = [raw for (raw,) in con.execute(
                "select tool_calls from messages where session_id = ? and tool_calls is not null "
                "and (active = 1 or active is null) order by timestamp, id", (session_id,)).fetchall()]
    except sqlite3.Error:
        return empty, "state.db could not be read"
    found, _ = read(calls, cwd, os.path.dirname(os.path.abspath(state_db)))
    return {"cards": found["cards"], "emails": found["emails"], "commits": found["commits"],
            "files": [shown_path(path) for path in found["files"]]}, None


def read_runs(db, state_db=None, keep=10, prompts=None):
    """`job_id` -> its last `keep` runs, newest first, and the reason when there are none, `(value, reason)`.

    A finished run whose Hermes session holds an effects record carries it too, so the page shows one run's card
    moves beside its status. `prompts` maps each agent job to its prompt, since only those jobs match a current
    `cron` session by time. A session two runs claim goes to neither.
    """
    if not os.path.exists(db):
        return {}, "no executions table on this machine"
    state = None
    try:
        state = open_read(state_db) if state_db and os.path.exists(state_db) else None
    except sqlite3.Error:
        pass
    try:
        return runs_with_effects(db, state_db, state, keep, prompts or {})
    finally:
        if state is not None:
            state.close()


def runs_with_effects(db, state_db, state, keep, prompts):
    """What `read_runs` answers, with `state` the one open read of state.db every run shares: opening it anew for each
    run cost more than all the queries."""
    runs, sessions = {}, {}
    try:
        with closing(open_read(db)) as con:
            rows = con.execute("""select job_id, claimed_at, started_at, finished_at, status, error, delivery_outcome from (
                select *, row_number() over (partition by job_id order by claimed_at desc) n from executions) where n <= ?""", (keep,))
            for job_id, claimed, started, finished, status, error, delivery in rows:
                run = {"at": started or claimed, "finished": finished, "status": status,
                       "error": (error or "")[:300], "delivery": delivery}
                if finished:
                    session = matched_session(state_db, job_id, run["at"], finished, prompts.get(job_id), state)
                    if session:
                        sessions.setdefault(session, []).append(run)
                runs.setdefault(job_id, []).append(run)
    except sqlite3.Error:
        return {}, "the executions table could not be read"
    for session, claimed_by in sessions.items():
        if len(claimed_by) == 1:
            claimed_by[0]["effects"] = session_effects(state_db, session, state)[0]
    return runs, (None if runs else "no execution in Hermes's table")
