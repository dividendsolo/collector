#!/usr/bin/env python3
"""Print, as JSON, what collect.py's replay window reader says about one foreman folder (collector#511).

`tests/crew-replay-reader.test.ts` drives this: a case holds the files of a foreman folder and the modification
time of each, so the reading a machine does for one window is tested without anyone's own runs. By hand:

    printf '%s' '{"from": 1796100000, "to": 1796186400, "files": {"build-x-1-20261201-100000.log": {"mtime": 1796110800}}}' | python3 tests/replay.driver.py
"""
import json
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import collect


def main():
    case = json.load(sys.stdin)
    folder = tempfile.mkdtemp()
    for name, spec in (case.get("files") or {}).items():
        path = os.path.join(folder, name)
        with open(path, "w") as f:
            f.write(spec.get("content", ""))
        if "mtime" in spec:
            os.utime(path, (spec["mtime"], spec["mtime"]))
    directory = os.path.join(folder, "not-there") if case.get("missing") else folder
    print(json.dumps(collect.crew_run_files(case["from"], case["to"], directory)))


if __name__ == "__main__":
    main()
