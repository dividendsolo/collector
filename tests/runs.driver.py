#!/usr/bin/env python3
"""Print, as JSON, what collect.py's foreman-runs reader says about one case on stdin (collector#264).

`tests/runs-reader.test.ts` drives this: a case holds the log files of a foreman folder under the names the foreman
writes them, the modification time of each, and the folder's own foreman.log, so the reading a machine does is tested
without anyone's own runs. By hand:

    printf '%s' '{"profile": "x-builder", "files": {"build-x-1-20261201-100000.log": {"content": "# 2026-12-01 10:00:00 x-builder in /tmp/x\\n", "mtime": 1796122800}}}' | python3 tests/runs.driver.py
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
    if case.get("foreman") is not None:
        with open(os.path.join(folder, "foreman.log"), "w") as f:
            f.write(case["foreman"])
    directory = os.path.join(folder, "not-there") if case.get("missing") else folder
    print(json.dumps(collect.foreman_runs(case.get("profile") or "", directory, case.get("limit") or collect.FOREMAN_RUNS)))


if __name__ == "__main__":
    main()
