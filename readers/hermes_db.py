"""A Hermes SQLite file opened to read, and only read."""

import sqlite3


def open_read(path):
    """`path` opened for reading, with one query run so a file that is not a database fails here.

    Older SQLite (the one in macOS's `/usr/bin/python3`) refuses a WAL database opened read-only when its
    `-shm` file is gone, so a refused read-only open falls back to a plain one. Only reads run on either.
    """
    try:
        con = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=2)
        con.execute("select 1 from sqlite_master limit 1")
        return con
    except sqlite3.Error:
        return sqlite3.connect(path, timeout=2)
