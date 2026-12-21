"""A file opened for reading, never through a symlink, and only when it is a plain file.

A folder the read owns is writable from a container, so a link or a FIFO named like one of its files must not show
the read another file, and must not hang the snapshot. `O_NOFOLLOW` makes the open itself refuse a link, so no
check-then-open race is left; `O_NONBLOCK` and the regular-file check keep a FIFO from running the read forever.
"""

import os
import stat

NOT_A_FILE = "not a plain file this read opens"


def open_text(path):
    """The file at `path` opened for reading, as `(handle, None)` or `(None, reason)`. The caller closes the handle."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        return None, NOT_A_FILE
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        return None, NOT_A_FILE
    return os.fdopen(fd, errors="replace"), None
