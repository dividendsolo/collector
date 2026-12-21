#!/usr/bin/env python3
"""Print, as JSON, what collect.py's `recent_runs` reads from an in-test state.db and executions.db.

`tests/run-effects.test.ts` drives this: a case holds the sessions with their tool calls and the executions to match.
The databases live in a throwaway folder, never the owner's `~/.hermes`: that folder stands in for the user's home
(`<user>`), and its `.hermes` folder is the profile home (`<home>`) that holds the state.db. The effects themselves
come from `readers/run_effects.py`, which `tests/snapshot-readers.driver.py` covers on its own (collector#40).
"""
import json
import os
import sqlite3
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import collect


def main():
    case = json.load(sys.stdin)
    user = os.path.realpath(tempfile.mkdtemp())
    os.environ["HOME"] = user
    root = os.path.join(user, ".hermes")
    os.makedirs(root)

    def place(text):
        return text.replace("<home>", root).replace("<user>", user) if isinstance(text, str) else text

    state = os.path.join(root, "state.db")
    executions = os.path.join(root, "executions.db")
    con = sqlite3.connect(state)
    con.execute("create table sessions (id text primary key, source text, cwd text, started_at real)")
    con.execute(
        "create table messages (id integer primary key autoincrement, session_id text, role text, content text, "
        "tool_call_id text, tool_calls text, tool_name text, timestamp real, active integer default 1)")
    for s in case.get("sessions") or []:
        con.execute("insert into sessions values (?, ?, ?, ?)",
                    (s["id"], s.get("source", "cron"), place(s.get("cwd")), s.get("started_at", 0)))
        if s.get("prompt") is not None:
            con.execute("insert into messages (session_id, role, content, timestamp) values (?, 'user', ?, -1)",
                        (s["id"], s["prompt"]))
        for i, call in enumerate(s.get("tool_calls") or []):
            con.execute(
                "insert into messages (session_id, role, tool_calls, timestamp) values (?, ?, ?, ?)",
                (s["id"], "assistant", place(json.dumps([call])), i))
    con.commit()
    con.close()
    con = sqlite3.connect(executions)
    con.execute(
        "create table executions (job_id text, claimed_at text, started_at text, finished_at text, status text, "
        "error text, delivery_outcome text)")
    for e in case.get("executions") or []:
        con.execute("insert into executions values (?, ?, ?, ?, ?, ?, ?)",
                    (e["job_id"], e.get("claimed_at"), e.get("started_at"), e.get("finished_at"),
                     e.get("status", "completed"), e.get("error", ""), e.get("delivery_outcome")))
    con.commit()
    con.close()
    runs = collect.recent_runs(executions, state_db=state, prompts=case.get("prompts"))
    print(json.dumps({"runs": runs}).replace(user, "<user>"))


if __name__ == "__main__":
    main()
