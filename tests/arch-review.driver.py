#!/usr/bin/env python3
"""Print, as JSON, what collect.py's architecture report reader says about one case on stdin (collector#566).

`tests/arch-review.test.ts` drives this: a case holds the files under a reports folder, by their path in it, and the
reads to try as `[repo, day]` pairs. A file named `../<x>` sits beside the folder, so a read that escapes it would
show that file. A spec with `link` is a symlink to a file outside the folder.
"""
import json
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import collect


def main():
    case = json.load(sys.stdin)
    top = tempfile.mkdtemp()
    folder = os.path.join(top, "arch-reviews")
    os.makedirs(folder)
    for name, spec in (case.get("files") or {}).items():
        path = os.path.normpath(os.path.join(folder, name))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        if "link" in spec:
            target = os.path.join(top, "linked.html")
            with open(target, "w") as f:
                f.write(spec["link"])
            os.symlink(target, path)
            continue
        with open(path, "w") as f:
            f.write(spec.get("content", ""))
    print(json.dumps([collect.arch_review(repo, day, folder) for repo, day in case.get("reads") or []]))


if __name__ == "__main__":
    main()
