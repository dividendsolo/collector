#!/usr/bin/env python3
"""Print, as JSON, what one reader in `readers/` says about one case on stdin.

`tests/snapshot-readers.test.ts` drives this: a case names the reader and carries the text a machine's tool printed, so every
reader is tested on real tool output without a host and without importing or running `collect.py`. By hand:

    echo '{"reader": "launchd", "text": "PID\tStatus\tLabel\n712\t0\tcom.example.collector\n"}' \
      | python3 tests/snapshot-readers.driver.py
"""
import importlib
import json
import os
import sys
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def main():
    case = json.load(sys.stdin)
    reader = importlib.import_module("readers." + case["reader"])
    fn = getattr(reader, case.get("fn") or "read")
    if "args" in case:
        args = list(case["args"])
    elif "text" in case:
        args = [case["text"]]
    else:
        args = [""]
    if case.get("now"):
        args.append(datetime.fromisoformat(case["now"]))
    out = fn(*args, **case.get("kwargs", {}))
    value, reason = out if case.get("unpack", True) else (out, None)
    json.dump({"value": value, "reason": reason}, sys.stdout,
              default=lambda at: at.isoformat() if hasattr(at, "isoformat") else str(at))
    print()


if __name__ == "__main__":
    main()
