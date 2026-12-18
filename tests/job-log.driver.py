#!/usr/bin/env python3
"""Print, as JSON, what collect.py's `job_log` reader says about one failed job, on stdin.

`tests/job-failure-reason.test.ts` drives this: a case holds the files to write into a throwaway home, under
`cron/` and `logs/`, the job's record and its script's text, so the reading a machine does is tested without
the owner's own `~/.hermes`. The throwaway home becomes `$HOME` first, so a script's `$HOME/.hermes/logs/x.log`
resolves inside it. By hand:

    echo '{"files": {"logs/oss-release.log": {"content": "images FAIL 11 hit(s)\\n"}},
           "job": {"id": "abc", "last_status": "error"}}' | python3 tests/job-log.driver.py
"""
import json
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

root = tempfile.mkdtemp()
os.environ["HOME"] = root

import collect


def main():
    case = json.load(sys.stdin)
    home = os.path.join(root, ".hermes")
    for rel, spec in (case.get("files") or {}).items():
        path = os.path.join(home, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as f:
            f.write(spec.get("content", ""))
    print(json.dumps(collect.job_log(home, case.get("job") or {}, case.get("script") or "")))


if __name__ == "__main__":
    main()
