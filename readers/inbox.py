"""The message lines a machine's jobs and agents wrote under `~/.hermes/inbox`, as its rows."""

import hashlib
import json

from readers.epoch import epoch

SCHEMES = ("http://", "https://")
OWNER = "owner"


def row_id(entry):
    """The row's own identity: the `id` its writer set, else a digest of the line's own facts."""
    given = str(entry.get("id") or "").strip()
    if given:
        return given
    seed = "\x1f".join(str(entry.get(key) or "") for key in ("at", "source", "text"))
    return hashlib.sha1(seed.encode("utf-8")).hexdigest()[:16]


def addressed_to(entry, owner=OWNER):
    """The name a message line is addressed to: its own `to`, else the owner."""
    to = entry.get("to")
    return to.strip() if isinstance(to, str) and to.strip() else owner


def read(texts, owner=OWNER):
    """One row per message line in the texts of `<home>/.hermes/inbox/*.jsonl`, oldest first.

    Nothing here is another job's failure: a line that is not JSON, a line that is not an object and a line with no
    `text` are each skipped, so one bad file cannot take a machine's whole read down. A line with no readable `at` is
    kept — a job that wrote one wrote it — and sorts as the oldest.
    """
    rows = []
    for text in texts or ():
        for line in (text or "").splitlines():
            try:
                entry = json.loads(line)
            except ValueError:
                continue
            if not isinstance(entry, dict) or not str(entry.get("text") or "").strip():
                continue
            href = str(entry["href"]) if entry.get("href") else ""
            rows.append({
                "id": row_id(entry),
                "source": str(entry.get("source") or ""),
                "to": addressed_to(entry, owner),
                "text": str(entry["text"]),
                "href": href if href.lower().startswith(SCHEMES) else None,
                "at": epoch(entry.get("at")),
            })
    return sorted(rows, key=lambda r: r["at"] or 0), (None if rows else "no message line in this text")
