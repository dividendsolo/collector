"""The firewall's own text, as the reach it gives: `ufw status verbose` on Linux, `socketfilterfw` on a Mac."""

import re

RULE = re.compile(r"^(?P<to>.+?)\s+(?P<action>ALLOW|DENY|REJECT|LIMIT)(?:\s+(?P<dir>IN|OUT|FWD))?\s+(?P<frm>.+?)\s*$")
INTERPRETERS = re.compile(r"^(node|bun|deno|python[\d.]*|python\.app|ruby|perl|php|java)$", re.I)


def name_of(path):
    """A program's own name out of its path: the file name, so `/usr/bin/ruby` is `ruby`."""
    return (path or "").rstrip("/").rsplit("/", 1)[-1]


def read(text):
    """`ufw status verbose` -> {active, incoming, rules}, and why no firewall was read. `incoming` is the default for
    incoming traffic ("deny", "reject" or "allow"); each rule is {action, proto, ports, iface, any}: `ports` the port
    numbers it names (a range is its two ends inclusive), `iface` the interface an `on <iface>` rule is bound to, `any`
    true when it names no port. Only incoming ALLOW and LIMIT rules from anywhere decide reach; a rule from one address
    is a hole for that address alone, and this reader leaves it out (it widens nothing for the internet as a whole)."""
    if not text or "Status:" not in text:
        return None, "no ufw status in this text"
    active = bool(re.search(r"^Status:\s*active", text, re.M))
    m = re.search(r"^Default:\s*(\w+)\s*\(incoming\)", text, re.M)
    out = {"active": active, "incoming": (m.group(1).lower() if m else "deny"), "rules": []}
    for line in text.splitlines():
        r = RULE.match(line.strip())
        if not r or r.group("to") in ("To", "--"):
            continue
        if (r.group("dir") or "IN") != "IN" or r.group("action") not in ("ALLOW", "LIMIT"):
            continue
        frm = r.group("frm").replace("(v6)", "").strip()
        if frm not in ("Anywhere", "Anywhere on any"):
            continue
        to = r.group("to").replace("(v6)", "").strip()
        iface = None
        on = re.search(r"\bon\s+(\S+)", to)
        if on:
            iface = on.group(1)
            to = to[: on.start()].strip()
        rule = {"action": r.group("action").lower(), "proto": None, "ports": [], "iface": iface, "any": False}
        if to in ("Anywhere", ""):
            rule["any"] = True
        else:
            spec, _, proto = to.partition("/")
            rule["proto"] = proto.lower() or None
            for part in spec.split(","):
                lo, _, hi = part.partition(":")
                if lo.isdigit():
                    rule["ports"].append([int(lo), int(hi) if hi.isdigit() else int(lo)])
        if rule["any"] or rule["ports"]:
            out["rules"].append(rule)
    return out, None


def read_mac(state, apps=""):
    """The macOS application firewall from `socketfilterfw --getglobalstate --getblockall --getstealthmode
    --getallowsigned` (`state`) and `--listapps` (`apps`) -> {active, block_all, stealth, allow_builtin, allow_signed,
    apps: [{path, allow}]}, and why no firewall was read. All of it reads without a password. The Mac firewall allows
    or blocks programs, not ports, so it changes no port's reach here: it is read for the Security checks.

    A process the firewall daemon will not answer (one started in a desktop session that has ended, or a denied
    mach-lookup) gets the tool's own defaults instead: firewall off, stealth off, both signed-software allows on, and
    no app list. A Mac that answers lists its apps whether its firewall is on or off, so "off" with no app at all is
    that default answer, not a reading (collector#561)."""
    if not state or "Firewall" not in state:
        return None, "socketfilterfw printed nothing"

    def has(pattern):
        return bool(re.search(pattern, state, re.I))

    out = {
        "active": has(r"Firewall is enabled"),
        "block_all": has(r"block all state set to enabled"),
        "stealth": has(r"stealth mode is on"),
        "allow_builtin": has(r"allow built-in signed software ENABLED"),
        "allow_signed": has(r"allow downloaded signed software ENABLED"),
        "apps": [],
    }
    path = None
    for line in (apps or "").splitlines():
        m = re.match(r"^\s*\d+\s*:\s*(.+?)\s*$", line)
        if m:
            path = m.group(1)
            continue
        m = re.search(r"\((Allow|Block) incoming connections\)", line)
        if m and path:
            out["apps"].append({"path": path, "allow": m.group(1) == "Allow",
                                "interpreter": bool(INTERPRETERS.match(name_of(path)))})
            path = None
    if not out["active"] and not out["apps"]:
        return None, "socketfilterfw gave the answer of a process outside a live desktop session"
    return out, None
