#!/usr/bin/env python3
"""Print, as JSON, what collect.py's `hermes_jobs` reader says about one throwaway Hermes home, on stdin.

`tests/hermes-dry-runs.test.ts` drives this: a case holds the `jobs.json` body, the rows of `executions.db`, and
the dry-run report files under `dry-runs/<script>/`, so the reading a machine does is tested without the owner's
own `~/.hermes`. The throwaway home becomes `$HOME` first, so collect.py's module-level `HOME` and `HERMES` point
inside it.
"""
import json
import os
import sqlite3
import sys
import tempfile
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

root = tempfile.mkdtemp()
os.environ["HOME"] = root

import collect


def main():
    case = json.load(sys.stdin)
    home = os.path.join(root, ".hermes")
    cron = os.path.join(home, "cron")
    os.makedirs(cron, exist_ok=True)
    jobs_path = os.path.join(cron, "jobs.json")
    if case.get("jobs_unreadable"):
        os.makedirs(jobs_path)
    else:
        with open(jobs_path, "w") as f:
            if "jobs_text" in case:
                f.write(case["jobs_text"])
            else:
                json.dump(case.get("jobs") or {"jobs": []}, f)
    db = os.path.join(cron, "executions.db")
    con = sqlite3.connect(db)
    con.execute(
        "create table executions (job_id text, claimed_at text, started_at text, finished_at text, "
        "status text, error text, delivery_outcome text)"
    )
    con.executemany("insert into executions values (?, ?, ?, ?, ?, ?, ?)", case.get("executions") or [])
    con.commit()
    con.close()
    for rel, body in (case.get("dry_runs") or {}).items():
        path = os.path.join(home, "dry-runs", rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as f:
            f.write(body if isinstance(body, str) else json.dumps(body))
    now = datetime.fromisoformat(case["now"])
    print(json.dumps(collect.hermes_jobs(now)))


if __name__ == "__main__":
    main()
