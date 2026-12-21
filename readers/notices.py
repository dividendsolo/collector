"""The notice lines a machine's jobs wrote under `~/.hermes/notices`, as its rows."""

import json

from readers.epoch import epoch

KEEP_S = 21 * 86400
SCHEMES = ("http://", "https://")
PAGE_SCHEME = "#/"
NOTICE = "no notice line in this text"


def resolved(entry, later):
    """A sign-in line resolves every notice before it for the same machine and provider."""
    if not entry.get("machine") or not entry.get("provider"):
        return False
    return any(
        isinstance(e, dict) and e.get("resolved") and e.get("machine") == entry["machine"]
        and e.get("provider") == entry["provider"]
        for e in later
    )


def href_of(entry):
    """The line's own link when it is a web address or Collector's own page address, else None."""
    href = str(entry["href"]) if entry.get("href") else ""
    return href if href.lower().startswith(SCHEMES) or href.startswith(PAGE_SCHEME) else None


def read(texts, now, keep_s=KEEP_S):
    """One row per notice line in the texts of `<home>/.hermes/notices/*.jsonl`, oldest first.

    Nothing here is another job's failure: a line that is not JSON, a line that is not an object, a line with no
    `text` and a line older than `keep_s` are each skipped, so one bad file cannot take a machine's whole read down.
    A line with no readable `at` is kept — a job that wrote one meant it.
    """
    rows = []
    for text in texts or ():
        entries = []
        for line in (text or "").splitlines():
            try:
                entries.append(json.loads(line))
            except ValueError:
                continue
        for i, entry in enumerate(entries):
            if not isinstance(entry, dict) or not str(entry.get("text") or "").strip():
                continue
            if resolved(entry, entries[i + 1 :]):
                continue
            at = epoch(entry.get("at"))
            if at is not None and now.timestamp() - at > keep_s:
                continue
            row = {
                "key": str(entry.get("key") or entry["text"]),
                "level": str(entry.get("level") or "info"),
                "text": str(entry["text"]),
                "href": href_of(entry),
                "at": at,
            }
            if entry.get("machine") and entry.get("provider"):
                row["login"] = {"machine": str(entry["machine"]), "provider": str(entry["provider"])}
            rows.append(row)
    return sorted(rows, key=lambda r: r["at"] or 0), (None if rows else NOTICE)
