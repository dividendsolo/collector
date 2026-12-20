"""The foreman's run logs that may overlap one window, as the Crew page's replay reads them."""

import os
import re
import time

STOP = 3 * 3600
FILE = re.compile(r"^(?:build|review|split)-(.+?)-(\d+)-(\d{6}|\d{8}-\d{6})\.log$")
NONE = "no foreman folder on this machine"


def read(start, end, directory, stop=STOP):
    """The run logs whose own end falls in the window or within a run's stop after it, `{present, offset, files}`.

    The window's picture needs the runs that started before it and ended inside it, so a file counts when its end
    falls in the window or within a run's own stop after it. No name is read or parsed here; a file's modification
    time is the coarse filter, and `lib/crew-replay.ts` reads the name. The answer carries this machine's UTC offset,
    because the name's own date is this machine's wall clock.
    """
    if not directory:
        return {"present": False, "files": []}, NONE
    try:
        names = os.listdir(directory)
    except OSError:
        return {"present": False, "files": []}, NONE
    files = []
    for name in names:
        if not name.endswith(".log") or not FILE.match(name):
            continue
        try:
            ended = os.path.getmtime(os.path.join(directory, name))
        except OSError:
            continue
        if start <= ended <= end + stop:
            files.append({"file": name, "ended": int(ended)})
    return {"present": True, "offset": int(time.localtime(start).tm_gmtoff),
            "files": sorted(files, key=lambda f: f["ended"])}, (None if files else "no run log in this window")
