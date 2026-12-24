"""The running tools: their sessions, the worktrees they sit in, and the models their own files record.

Every function here reads text a machine already printed, or a file a tool wrote. The commands stay in `collect.py`
and are handed in: the folder of a process (`cwd_of`), the checkout a folder sits in (`facts_of`), the model a Hermes
profile's database records (`agent_model`) and the ports a machine listens on (`ports`). So no function here runs a
command, and a case on a machine's own output is tested without a host.
"""

import glob
import os
import re

WORK_SCRIPT = "work script"
CLAUDE_HELPERS = ("daemon", "bg-pty-host", "bg-spare")
CLAUDE_HELPER_FLAGS = ("--bg-pty-host", "--bg-spare", "--daemon-worker")
DESKTOP_APP_CLAUDE = re.compile(r"/Claude/claude-code/[^/]+/[^/]+/claude\.app/Contents/MacOS/claude(?:\s|$)")
AGENT_SDK_CLAUDE = re.compile(r"/claude-agent-sdk[^/\s]*/claude(?:\s|$)")
TOOL_NAMES = {"claude": "Claude Code", "codex": "Codex", "pi": "Pi"}
PI_PROVIDERS = {"claude-code": "Claude subscription"}
NO_TERMINAL = {"?", "??", ""}
RUNNERS = {"bun", "node", "deno", "next", "ruby", "npx", "pnpm", "yarn"}
SUBCOMMANDS = {"run", "exec", "x"}
WRAPPERS = {"env", "sudo", "nice", "ionice", "nohup", "setsid", "stdbuf", "command", "exec", "script"}
SHELLS = {"sh", "bash", "zsh", "dash", "ksh"}
CREW_SLOTS = (("build-1", "build"), ("build-2", "build"), ("review", "review"))
TAIL_BYTES = 65536


def keyed(table):
    """A (tool, folder) table of what each session's own files recorded, from the mapping a caller builds on the
    machine, or the [tool, folder], value pairs a JSON caller sends."""
    if isinstance(table, dict):
        return table
    return {(tuple(key) if isinstance(key, list) else key): value for key, value in table}


def seconds(etime):
    """ps etime ([[dd-]hh:]mm:ss) -> seconds."""
    days, _, rest = etime.strip().rpartition("-")
    parts = [int(x) for x in rest.split(":")]
    while len(parts) < 3:
        parts.insert(0, 0)
    return int(days or 0) * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2]


def process_lines(out):
    """(pid, etime, command) for each line of `ps -axo pid=,etime=,command=`."""
    for line in (out or "").splitlines():
        parts = line.split(None, 2)
        if len(parts) == 3:
            yield parts[0], parts[1], parts[2]


def claude_helper(args):
    """True when the arguments after the program name are one of Claude Code's own helpers rather than a session
    (collector#34). A helper's marker is a flag or a subcommand, so it sits in the first arguments, before the `--`
    that opens the session it hosts and before any prompt: a session whose prompt says the word
    (`claude -p restart the daemon`) stays a session, and so does `claude --session-id ...`."""
    words = [arg.split("=", 1)[0] for arg in (args or "").split()[:3]]
    if not words:
        return False
    return words[0] in CLAUDE_HELPERS or any(word in CLAUDE_HELPER_FLAGS for word in words)


def desktop_app(command):
    """True for the Claude Code the Claude desktop app runs for its Code tab, and for the headless Claude a tool runs
    through the Claude Agent SDK (deepsec started 13 at once in one repo, 2026-12-04): the owner does not want those on
    the board as sessions."""
    return bool(DESKTOP_APP_CLAUDE.search(command or "") or AGENT_SDK_CLAUDE.search(command or ""))


def tool_of(command):
    """The coding tool one process runs: 'claude', 'codex', or None. An npm shim shows as `node .../codex.js`, so the
    program and its first argument are both read; a name that only holds the word (`claudette`, `codex-notes`) is not
    the tool. Claude Code's own helpers carry its name too and are not sessions, so they come back None (collector#34)."""
    if desktop_app(command):
        return None
    tokens = (command or "").split(None, 2)
    for i, token in enumerate(tokens[:2]):
        name = re.sub(r"\.(?:js|cjs|mjs|exe)$", "", os.path.basename(token))
        if name == "claude" and claude_helper(" ".join(tokens[i + 1:]) if len(tokens) > i + 1 else ""):
            return None
        if name in ("claude", "codex", "pi"):
            return name
        if name.startswith("codex-") and any(target in name for target in ("linux", "darwin", "windows", "musl", "gnu")):
            return "codex"
    return None


def under_pi(pid, parents, commands, depth=4):
    """True when a process runs under a Pi session: the `claude -p` Pi starts to reach the Claude subscription. It is
    Pi's own backend, not a Claude Code session of its own, so the Pi row stands for it (2026-11-04)."""
    seen, current = {pid}, parents.get(pid)
    while current and current not in seen and depth:
        if tool_of(commands.get(current) or "") == "pi":
            return True
        seen.add(current)
        current, depth = parents.get(current), depth - 1
    return False


def worktree_place(path):
    """(repo, card) when a folder sits in a card worktree (<repo>/.worktrees/<something>-<card>), else None."""
    m = re.search(r"/([\w.-]+)/\.worktrees/[^/]*-(\d+)(?:/|$)", path or "")
    return (m.group(1), int(m.group(2))) if m else None


def place(cwd, branch=None, root=None):
    """(repo, card) for a session's folder: the repo it runs in, and the card when the folder is a card worktree —
    the path of one of the foreman's worktrees, or a checkout on an agent/<card> branch. (None, None) outside a repo,
    which the page shows as "no repo"."""
    found = worktree_place(cwd)
    if found:
        return found, None
    if not root:
        return (None, None), None
    m = re.fullmatch(r"agent/(\d+)", (branch or "").strip())
    return (os.path.basename(root.rstrip("/")) or None, int(m.group(1)) if m else None), None


def tail_text(path, size=TAIL_BYTES):
    """The last bytes of a file: a session file can run to megabytes, and its newest lines say what is true now."""
    try:
        with open(path, "rb") as f:
            f.seek(max(0, os.path.getsize(path) - size))
            return f.read().decode(errors="ignore")
    except OSError:
        return ""


def model_in(text):
    """The last model a session file names, or None. `<synthetic>` is Claude Code's own placeholder, not a model."""
    for model in reversed(re.findall(r'"model"\s*:\s*"([^"]+)"', text or "")):
        if not model.startswith("<"):
            return model
    return None


def newest_file(paths):
    """The newest file of a list, or None when there is none (or one vanished under us)."""
    try:
        return max(paths, key=os.path.getmtime) if paths else None
    except OSError:
        return None


def home_of(home):
    """The home a tool keeps its session files under, when the caller names none."""
    return os.path.expanduser("~") if not home else home


def claude_model(cwd, home=None):
    """{"model": name} when a running Claude Code session in this folder recorded one under ~/.claude/projects,
    else {}. Claude Code names a folder there after its path, with dots and slashes as dashes."""
    if not cwd:
        return {}, None
    slug = cwd.replace("/", "-").replace(".", "-")
    path = newest_file(glob.glob(os.path.join(home_of(home), ".claude", "projects", slug, "*.jsonl")))
    model = model_in(tail_text(path)) if path else None
    return ({"model": model} if model else {}), None


def codex_model(cwd, home=None):
    """{"model": name} when a running Codex session in this folder recorded one in its rollout file under
    ~/.codex/sessions, else {}. Codex writes one jsonl per session, its first line naming the folder it runs in."""
    if not cwd:
        return {}, None
    files = glob.glob(os.path.join(home_of(home), ".codex", "sessions", "**", "*.jsonl"), recursive=True)
    try:
        files = sorted(files, key=os.path.getmtime, reverse=True)[:20]
    except OSError:
        files = files[:20]
    for path in files:
        try:
            with open(path, errors="replace") as f:
                head = f.readline(4000)
        except OSError:
            continue
        m = re.search(r'"cwd"\s*:\s*"([^"]*)"', head)
        if not m or m.group(1).rstrip("/") != cwd.rstrip("/"):
            continue
        model = model_in(tail_text(path))
        return ({"model": model} if model else {}), None
    return {}, None


def pi_model(cwd, home=None):
    """{"model": name, "provider": words} from the newest Pi session file for this folder, else {}. Pi keeps one jsonl
    per session under ~/.pi/agent/sessions/--<path with dashes>--. Its own model id can be `default` (the provider
    picks), so the last real model the provider reported wins over it."""
    if not cwd:
        return {}, None
    slug = "--" + cwd.strip("/").replace("/", "-") + "--"
    path = newest_file(glob.glob(os.path.join(home_of(home), ".pi", "agent", "sessions", slug, "*.jsonl")))
    text = tail_text(path) if path else ""
    models = [m for m in re.findall(r'"model"\s*:\s*"([^"]+)"', text) if m != "default" and not m.startswith("<")]
    providers = re.findall(r'"provider"\s*:\s*"([^"]+)"', text)
    row = {}
    if models:
        row["model"] = models[-1]
    if providers:
        row["provider"] = PI_PROVIDERS.get(providers[-1], providers[-1])
    return row, None


def tool_model(tool, cwd, home=None):
    """What a tool's own session files say about a session in this folder: {"model": name}, or {} when it recorded
    none. Nothing here goes near the network."""
    if tool == "pi":
        return pi_model(cwd, home)[0]
    return claude_model(cwd, home)[0] if tool == "claude" else codex_model(cwd, home)[0]


def is_tmux(command):
    """True when one `ps` line is tmux itself, server or client. A pid the read holds no line for is not tmux."""
    name = os.path.basename(command.split(None, 1)[0]) if (command or "").strip() else ""
    return name == "tmux" or name.startswith("tmux:")


def in_tmux(pid, parents, commands, depth=8):
    """True when a process runs inside tmux: one of its ancestors is tmux. `parents` maps a pid to the pid it runs
    under and `commands` a pid to its own command line, both from the same `ps` read of the machine. A parent the read
    does not hold, or a chain longer than `depth`, is not tmux, and the row keeps reading what it read before
    (collector#37)."""
    seen, current = {pid}, parents.get(pid)
    while current and current not in seen and depth:
        if is_tmux(commands.get(current)):
            return True
        seen.add(current)
        current, depth = parents.get(current), depth - 1
    return False


def rows(out, facts=None, models=None, skip=(), parents=None):
    """One row per running Claude Code or Codex session, named as the tool names itself ("Claude Code", "Codex"): the
    repo and card its folder is a card worktree for, and how long it has run. `facts` maps a pid to (folder, branch,
    checkout top level) and `models` maps (tool, folder) to what the tool's session files record. One Codex session per
    folder: Codex's npm shim and the binary under it are two processes of one run, so the longest-lived process is the
    one that shows. Every Claude Code process left once its helpers are gone is a session of its own, so two in one
    folder are two rows (collector#34: 3 sessions in the home folder showed as 1). `skip` holds the pids of processes
    another reader already shows. A session under tmux carries `"tmux": True` (collector#37), from `parents`, the
    pid -> parent map of the same `ps` read; the page's Running for cell reads `tmux` for it instead of `interactive`.
    """
    facts, parents = facts or {}, parents or {}
    models = keyed(models or {})
    commands = {pid: command for pid, _, command in process_lines(out)}
    found = {}
    for pid, etime, command in process_lines(out):
        if pid in skip:
            continue
        tool = tool_of(command)
        if not tool or (tool == "claude" and under_pi(pid, parents, commands)):
            continue
        cwd, branch, root = facts.get(pid, (None, None, None))
        key = (tool, cwd or f"pid {pid}", pid if tool in ("claude", "pi") else "")
        if key in found and found[key]["seconds"] >= seconds(etime):
            continue
        repo, card = place(cwd, branch, root)[0]
        row = {"repo": repo, "kind": "session", "card": card, "seconds": seconds(etime),
               "type": "agent", "name": TOOL_NAMES[tool], **models.get((tool, cwd), {})}
        if in_tmux(pid, parents, commands):
            row["tmux"] = True
        pane = re.search(r"/sessions/collector/pane-(\d+)\b", command or "")
        if pane:
            row["pane"] = "%" + pane.group(1)
        found[key] = row
    return [found[k] for k in sorted(found)], None


def headless(pid, ttys):
    """True for a coding tool whose terminal the `ps` read reported as none (`?` or `??`): a script or another tool
    runs it (deepsec ran 13 Claude processes through the Claude Agent SDK, 2026-12-04), so it is not a session a
    person has open. A pid the read holds no terminal line for is not proven headless and keeps its row (collector#65)."""
    return ttys is not None and ttys.get(pid) in NO_TERMINAL


def sessions(out, skip=(), parents=None, ttys=None, cwd_of=None, facts_of=None):
    """Every running Claude Code or Codex session on this machine, with the model its own session files record and
    whether it runs inside tmux (collector#37). `skip` holds the pids of processes another reader already shows.
    `ttys` maps a pid to its terminal; a tool with none is not a session. `cwd_of` and `facts_of` are the machine's
    own commands, handed in: a process's folder, and the (branch, top level) of the checkout that folder sits in."""
    facts, models = {}, {}
    parents = parents or {}
    skip = set(skip) | {pid for pid, _, _ in process_lines(out) if headless(pid, ttys)}
    commands = {pid: command for pid, _, command in process_lines(out)}
    for pid, _, command in process_lines(out):
        if pid in skip:
            continue
        tool = tool_of(command)
        if not tool or (tool == "claude" and under_pi(pid, parents, commands)):
            continue
        cwd = cwd_of(pid) if cwd_of else None
        branch, root = facts_of(cwd) if facts_of else (None, None)
        facts[pid] = (cwd, branch, root)
        if cwd and (tool, cwd) not in models:
            models[(tool, cwd)] = tool_model(tool, cwd)
    return rows(out, facts, models, skip, parents)


def program_name(command, depth=0):
    """The program a process runs, as a person would name it: `bun start`, `next-server`, `node next-server`. Wrappers
    and flags are dropped, a shell's own argument is read for the program inside it, and an interpreter or runner is
    named with the script under it. The ports it listens on are their own cell, so they are not here."""
    text = re.sub(r"^\s*cd\s+\S+\s*(?:&&|;|\|\|)\s*", "", command or "")
    tokens = text.split("&&")[-1].split()
    i = 0
    while i < len(tokens):
        token = tokens[i]
        if token.startswith("-") or "=" in token or token in WRAPPERS:
            i += 1
        elif os.path.basename(token) == "timeout":
            i += 2
        else:
            break
    if i >= len(tokens):
        return ""
    name = os.path.basename(tokens[i])
    if name in SHELLS:
        flag = next((j for j in range(i + 1, len(tokens)) if tokens[j].startswith("-") and "c" in tokens[j]), None)
        if flag is None or flag + 1 >= len(tokens) or depth > 2:
            return name
        return program_name(" ".join(tokens[flag + 1:]), depth + 1)
    if name in RUNNERS or re.fullmatch(r"python[\d.]*", name):
        rest = tokens[i + 1: i + 3]
        if name.startswith("python") and rest and rest[0] == "-m":
            rest = tokens[i + 2: i + 3]
        if rest and rest[0] in SUBCOMMANDS:
            rest = rest[1:]
        if rest and not rest[0].startswith("-"):
            name = f"{name} {os.path.basename(rest[0])}"
    return name


def descendants(pids, children, depth=3):
    """`pids` and everything started under them, a few levels deep: `script` runs a shell, the shell runs `bun start`,
    and the server under that holds the port."""
    seen, level = list(pids), list(pids)
    while level and depth:
        level = [kid for pid in level for kid in children.get(pid, []) if kid not in seen]
        seen.extend(level)
        depth -= 1
    return seen


def worktrees(out, steps=(), verifying=(), ports=None, children=None, agent_model=None):
    """One row per card worktree with a process in it, from `ps -axo pid=,etime=,command=` output: a Hermes agent
    working in a worktree is its own row, named after its profile with the model that profile records. A worktree the
    work script says it is on now — a live step file in `steps`, or a key in `verifying`, a worktree a verify run
    matched — gets no row here: the step's own read writes that row. Anything else is a leftover, a process nothing is
    working for: its own row, named after the program it runs and the port it listens on (`ports`, with `children` to
    reach the process that holds the socket), never after the work script (2026-10-25: "Foreman should never show
    building"). `agent_model` is the machine's own database read, handed in."""
    ports, children = ports or {}, children or {}
    verifying = {tuple(key) for key in verifying}
    stepped = {(st.get("repo"), st.get("card")) for st in steps}
    found = {}
    for pid, etime, line in process_lines(out):
        m = re.search(r"/([\w.-]+)/\.worktrees/(build|review)-(\d+)", line)
        if not m:
            continue
        key = (m.group(1), m.group(2), int(m.group(3)))
        row = found.setdefault(key, {"repo": key[0], "kind": key[1], "card": key[2], "type": "script",
                                     "name": None, "seconds": -1, "command": "", "pids": []})
        row["pids"].append(pid)
        if seconds(etime) >= row["seconds"]:
            row.update(seconds=seconds(etime), command=line)
        profile = re.search(r"(?:^|[\s'\"])\-p'?,?\s+'?([\w.-]+)'?,?\s+'?chat\b", line)
        if profile:
            row.update(type="agent", name=profile.group(1))
            path = re.search(r"(/[^\s'\"`]*/\.worktrees/(?:build|review)-\d+)", line)
            if path and "model" not in row and agent_model:
                row.update(agent_model(profile.group(1), path.group(1)) or {})
    kept = []
    for key, row in found.items():
        command, pids = row.pop("command", ""), row.pop("pids", [])
        if row["type"] == "agent":
            kept.append(row)
            continue
        if (key[0], key[2]) in stepped or key in verifying:
            continue
        row.update(type="leftover", kind="leftover", name=program_name(command))
        listening = sorted({port for pid in descendants(pids, children) for port in ports.get(pid, [])})
        if listening:
            row["port"] = listening[0]
        kept.append(row)
    return kept, None


def steps(rows, current, now, work_script=WORK_SCRIPT):
    """The rows `worktrees` read with the work script's own rows merged in, in key order: for each step file the
    script is on, the card's agent row keeps its place, and a card with no agent row gets the script's row named after
    its step, with the wait the step file carries (collector#220). `current` is the step files a machine's step read
    gave, and `now` is the epoch second the wait is measured against."""
    found = {(row["repo"], row["kind"], row["card"]): row for row in rows}
    for st in current:
        keys = [k for k in found if (k[0], k[2]) == (st["repo"], st["card"])]
        agents = [k for k in keys if found[k]["type"] == "agent"]
        if not agents:
            for k in keys:
                del found[k]
            agents = [(st["repo"], st["step"], st["card"])]
            found[agents[0]] = {
                "repo": st["repo"], "kind": st["step"], "card": st["card"], "type": "script", "name": work_script,
                "seconds": max(0, now - st["since"]),
                "stepSeconds": max(0, now - st.get("stepSince", st["since"])),
                **({"waitingForGate": True} if st.get("waitingForGate") else {})}
        wait = step_wait(st.get("wait"), now)
        for k in agents if wait else ():
            found[k]["wait"] = wait
    return [found[k] for k in sorted(found)], None


def step_wait(wait, now):
    if not isinstance(wait, dict) or not isinstance(wait.get("on"), str):
        return None
    until = wait.get("until")
    if not isinstance(until, (int, float)) or until <= now:
        return None
    return {"on": wait["on"], "why": wait.get("why") if isinstance(wait.get("why"), str) else None, "until": int(until)}


def profile_fallbacks(config_path):
    """The fallback providers of a Hermes config.yaml, in order (`fallback_providers:` list), read with a regex."""
    try:
        text = open(config_path).read()
    except OSError:
        return [], None
    block = re.search(r"^fallback_providers:[ \t]*\n((?:[ \t]+.*\n?)*)", text, re.M)
    return (re.findall(r"^[ \t]*-[ \t]*provider:[ \t]*(\S+)", block.group(1), re.M) if block else []), None


def crew_kinds():
    """Run kinds that are never a crew slot's card run: a session row and a leftover."""
    return ["leftover", "session"], None


def cwd_lsof(out, error=None):
    """The folder in `lsof -a -p <pid> -d cwd -Fn` output, or None: a Mac has no /proc, and a call that failed or
    printed no folder is a folder unknown, never a reason to stop the read."""
    if error:
        return None, error
    return next((line[1:] for line in (out or "").splitlines() if line.startswith("n/")), None), None
