"""The network answer: listening ports, who can connect to them, outbound connections, and the machine's networks."""

import ipaddress
import json
import platform
import re

WILDCARD_ADDRESSES = ("*", "0.0.0.0", "::", "0:0:0:0:0:0:0:0")
TAILNET_RANGES = (ipaddress.ip_network("100.64.0.0/10"), ipaddress.ip_network("fd7a:115c:a1e0::/48"))
PRIVATE_RANGES = tuple(ipaddress.ip_network(n) for n in (
    "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "fc00::/7", "fe80::/10"))
VIRTUAL_INTERFACES = re.compile(r"^(lo|tailscale|utun|docker|br-|veth|virbr|vmnet|bridge|awdl|llw|anpi|ap\d|gif|stf)")
REACH_RANK = {"internet": 0, "firewalled": 1, "lan": 2, "tailnet": 3, "machine": 4}
KNOWN_PROGRAMS = {
    "controlcenter": "macOS Control Center. Its ports 5000 and 7000 are the AirPlay Receiver: other Apple devices on "
                     "the network can send audio, video or a screen mirror to this Mac.",
    "rapportd": "macOS Handoff and Universal Clipboard: lets your own Apple devices pass work and the clipboard to "
                "this Mac.",
    "sharingd": "macOS sharing: AirDrop and the other Continuity features.",
    "replicatord": "macOS iPhone Mirroring and widget sync with your iPhone.",
    "mdnsresponder": "macOS Bonjour: finds printers, speakers and other devices on the local network.",
    "localsend": "LocalSend: sends and receives files with other devices on the local network.",
    "com.docker.backend": "Docker Desktop: forwards the ports of running containers to this machine.",
    "docker-proxy": "Docker: forwards a container's port to this machine.",
    "brave browser helper": "Brave's network helper. Port 5353 is mDNS: the browser looks for Chromecasts and other "
                            "devices on the local network.",
    "google chrome helper": "Chrome's network helper. Port 5353 is mDNS: the browser looks for Chromecasts and other "
                            "devices on the local network.",
    "postgres": "PostgreSQL database server.",
    "sshd": "OpenSSH server: lets you log in to this machine over SSH.",
    "tailscaled": "Tailscale: the tailnet's own connection. Port 41641 is how tailnet devices reach this machine.",
    "avahi-daemon": "Avahi: Linux's mDNS, finds and announces devices on the local network.",
    "systemd-resolved": "systemd's DNS resolver, for this machine alone.",
    "dhclient": "DHCP client: gets this machine's IP address from the network.",
    "systemd-networkd": "systemd's network manager: gets this machine's IP address from the network (DHCP).",
    "cupsd": "CUPS: the printing service.",
    "smbd": "Samba: Windows file sharing.",
    "next-server": "A Next.js web app server. Port 4000 is Collector; any other port is a dev server.",
    "bun": "A program run with Bun (a JavaScript runtime). Its path below says which one.",
    "node": "A program run with Node.js. Its path below says which one.",
    "ssh": "An SSH tunnel: forwards this port to another machine.",
    "google chrome": "Google Chrome. Port 9222 is its remote debugging port, used by browser automation.",
    "brave browser": "Brave browser.",
    "logipluginservice": "Logitech Options+: the Logitech mouse and keyboard software.",
    "raycast backend": "Raycast, the macOS launcher.",
    "code helper": "VS Code's helper process.",
    "code helper (plugin)": "VS Code's extension host.",
    "hermes": "Hermes: the agent gateway and its jobs.",
    "java": "A Java program. Its command below says which one (signal-cli is the Signal messenger bridge).",
    "pi": "pi, the coding agent.",
    "hex": "Hex, the macOS dictation app.",
}
SS_INFO_FIELDS = ("bytes_sent", "bytes_received")


def in_tailnet(ip):
    return any(ip.version == net.version and ip in net for net in TAILNET_RANGES)


def is_private(ip):
    return any(ip.version == net.version and ip in net for net in PRIVATE_RANGES)


def parse_ip_addr(text):
    """`ip -o addr show` -> (interface, ip_interface): `2: eth0    inet 192.0.2.5/24 brd ...`, one per line."""
    out = []
    for line in (text or "").splitlines():
        fields = line.split()
        if len(fields) < 4 or fields[2] not in ("inet", "inet6"):
            continue
        try:
            out.append((fields[1], ipaddress.ip_interface(fields[3])))
        except ValueError:
            continue
    return out


def parse_ifconfig(text):
    """`ifconfig` (macOS) -> (interface, ip_interface). An interface's line starts at the left (`en0: flags=...`);
    its addresses follow, indented: `inet 192.0.2.5 netmask 0xffffff00` and `inet6 fe80::1%en0 prefixlen 64`."""
    out, iface = [], None
    for line in (text or "").splitlines():
        if line and not line[0].isspace():
            iface = line.split(":", 1)[0]
            continue
        fields = line.split()
        if iface is None or len(fields) < 2 or fields[0] not in ("inet", "inet6"):
            continue
        address = fields[1].split("%", 1)[0]
        prefix = None
        if "netmask" in fields and fields.index("netmask") + 1 < len(fields):
            mask = fields[fields.index("netmask") + 1]
            prefix = bin(int(mask, 16)).count("1") if mask.startswith("0x") else mask
        elif "prefixlen" in fields and fields.index("prefixlen") + 1 < len(fields):
            prefix = fields[fields.index("prefixlen") + 1]
        try:
            out.append((iface, ipaddress.ip_interface(f"{address}/{prefix}" if prefix is not None else address)))
        except ValueError:
            continue
    return out


def machine_networks(addresses):
    """The networks this machine is on, from its own addresses: `lan`, the private networks it is on (a home Wi-Fi
    is `192.168.1.0/24`); `internet`, its public addresses (a VPS); `tailnet`, its Tailscale address or None.
    Loopback, link-local and the bridges inside the machine are no network another machine is on."""
    lan, internet, tailnet = [], [], None
    for iface, ifc in addresses:
        if not hasattr(ifc, "ip"):
            ifc = ipaddress.ip_interface(ifc)
        ip = ifc.ip
        if ip.is_loopback or ip.is_link_local or ip.is_unspecified or ip.is_multicast:
            continue
        if in_tailnet(ip):
            tailnet = tailnet or str(ip)
            continue
        if VIRTUAL_INTERFACES.match(iface or ""):
            continue
        if is_private(ip):
            lan.append(str(ifc.network))
        else:
            internet.append(str(ip))
    return {"lan": sorted(set(lan)), "internet": sorted(set(internet)), "tailnet": tailnet}


def reach_of(address, networks):
    """(who can connect to a socket bound on `address`, and whether the machine's tailnet can as well):
    - `machine`: only this machine (127.0.0.1, ::1);
    - `tailnet`: the machines on its tailnet (a Tailscale address);
    - `lan`: the machines on its local network (a private or link-local address, or every address of a machine
      that has no public one);
    - `internet`: anyone on the internet (any other address, or every address of a machine that has a public one).
    An address that cannot be placed reads as the internet, not as private: the flag is the safe direction."""
    a = (address or "").strip().strip("[]").lower().split("%", 1)[0]
    if a in WILDCARD_ADDRESSES:
        everywhere = "lan" if networks.get("lan") and not networks.get("internet") else "internet"
        return everywhere, bool(networks.get("tailnet"))
    if a == "localhost":
        return "machine", False
    try:
        ip = ipaddress.ip_address(a)
    except ValueError:
        return "internet", False
    if getattr(ip, "ipv4_mapped", None):
        ip = ip.ipv4_mapped
    if ip.is_loopback:
        return "machine", False
    if in_tailnet(ip):
        return "tailnet", False
    if is_private(ip):
        return "lan", False
    return "internet", False


def split_address(text):
    """(address, port) out of the text the two tools print for one socket: `127.0.0.53%lo:53`, `[::1]:631`,
    `*:3000`, `100.64.0.10%tailscale0:49375`, and an IPv6 bind with both, `[fd7a:115c:a1e0::1]%tailscale0:40724`.
    The zone ss appends to a bind and the brackets around an IPv6 address are not part of either; the port is None
    when there is not one."""
    address, _, port = (text or "").strip().rpartition(":")
    address = address.split("%", 1)[0].strip().strip("[]")
    return (address, int(port)) if port.isdigit() else (address, None)


def parse_ss(text):
    """`ss -tulnp` output -> one row per listening TCP or UDP socket: protocol, address, port, and the process that
    owns it, where this user may read one (`-p` shows the user's own processes without sudo, so a socket of
    another user's keeps its address and port and no name). The header line, and anything that is not a socket
    line, is skipped."""
    out = []
    for line in (text or "").splitlines():
        fields = line.split()
        proto = fields[0].lower() if fields else ""
        if proto not in ("tcp", "udp") or len(fields) < 6:
            continue
        address, port = split_address(fields[4])
        if port is None:
            continue
        owner = re.search(r'\("([^"]*)",pid=(\d+)', line)
        out.append({"proto": proto, "address": address, "port": port,
                    "process": owner.group(1) if owner else None, "pid": owner.group(2) if owner else None})
    return out


def parse_lsof(text):
    """`lsof -nP -iTCP -sTCP:LISTEN` or `lsof -nP -iUDP` output -> the same rows as `parse_ss`. lsof prints the
    command and its pid at the left and the protocol and the socket at the right (`TCP *:3000 (LISTEN)`), so the
    process is the first field and the address the token after the protocol; the state lsof appends is not part
    of it. `-iUDP` lists connected sockets too (`UDP 192.0.2.5:60000->198.51.100.1:443`); they listen on nothing
    and are skipped."""
    out = []
    for line in (text or "").splitlines():
        fields = line.split()
        if len(fields) < 3 or not fields[1].isdigit():
            continue
        proto = next((i for i, word in enumerate(fields) if word.lower() in ("tcp", "udp")), None)
        if proto is None or proto + 1 >= len(fields):
            continue
        if "->" in fields[proto + 1]:
            continue
        address, port = split_address(fields[proto + 1])
        if port is None:
            continue
        out.append({"proto": fields[proto].lower(), "address": address, "port": port,
                    "process": fields[0] or None, "pid": fields[1]})
    return out


def ps_details(text, args=None):
    """`ps -axo pid=,ppid=,user=,etime=,comm=` -> pid -> {ppid, user, seconds, path}. `comm` is the program's full
    path on a Mac and its short name on Linux, and it may hold spaces (`Brave Browser Helper.app/...`), so it is the
    rest of the line."""
    out = {}
    for line in (text or "").splitlines():
        parts = line.split(None, 4)
        if len(parts) < 5 or not parts[0].isdigit():
            continue
        try:
            secs = seconds(parts[3])
        except ValueError:
            secs = None
        out[parts[0]] = {"ppid": parts[1], "user": parts[2], "seconds": secs, "path": parts[4].strip()}
    for line in (args or "").splitlines():
        parts = line.split(None, 1)
        if len(parts) != 2 or parts[0] not in out:
            continue
        d, command = out[parts[0]], parts[1].strip()
        d["command"] = command[:300]
        short = d["path"]
        if len(short) >= 15 and command.startswith(short):
            d["path"] = command.split(")", 1)[0] + ")" if "(" in short else command.split()[0]
        elif len(short) >= 15 and file_name(command.split()[0]).startswith(short):
            d["path"] = command.split()[0]
    return out


def seconds(etime):
    """`ps` elapsed time (`03-15:01:06`, `01:02:03`, `04:05`) -> seconds."""
    days, _, rest = etime.strip().rpartition("-")
    parts = [int(x) for x in rest.split(":")]
    while len(parts) < 3:
        parts.insert(0, 0)
    return int(days or 0) * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2]


def file_name(path):
    """A program's own name out of its path: the file name, so `/usr/libexec/rapportd` is `rapportd`."""
    return (path or "").rstrip("/").rsplit("/", 1)[-1] or None


def process_info(pid, details, args=None):
    """What the tooltip on a listening process says (collector#65): its full name (lsof cuts a name to nine letters,
    `ControlCe`), what it is when it is a program we know, how long it has run, what started it, its user and its
    path. None for a socket with no pid, or a pid `ps` did not list."""
    if isinstance(details, str):
        details = ps_details(details, args)
    d = details.get(str(pid)) if pid else None
    if not d:
        return None
    name = file_name(d["path"])
    known = KNOWN_PROGRAMS.get((name or "").lower()) or KNOWN_PROGRAMS.get((name or "").split(" (", 1)[0].lower())
    parent = details.get(d["ppid"])
    started_by = file_name(parent["path"]) if parent else None
    if d["ppid"] == "1":
        started_by = "launchd" if platform.system() == "Darwin" else "systemd"
    return {"name": name, "about": known, "seconds": d["seconds"],
            "started_by": started_by, "user": d["user"], "path": d.get("command") or d["path"]}


def firewall_lets_in(fw, proto, port, iface=None):
    """True when the firewall lets a connection from anywhere reach this port, on `iface` if given (an `on <iface>`
    rule opens that interface only). An inactive firewall, or one whose incoming default is allow, lets everything
    in."""
    if not fw or not fw.get("active") or fw.get("incoming") == "allow":
        return True
    for rule in fw.get("rules", []):
        if rule.get("iface") and rule["iface"] != iface:
            continue
        if rule.get("proto") and rule["proto"] != proto:
            continue
        if rule.get("any") or any(lo <= port <= hi for lo, hi in rule.get("ports", [])):
            return True
    return False


def tailnet_peers(text):
    """`tailscale status --json` -> Tailscale IP -> the device's name, so the page names who may connect (a laptop,
    Pixel 8 Pro) rather than an address. {} with no readable status."""
    try:
        d = json.loads(text or "")
    except ValueError:
        return {}
    if not isinstance(d, dict):
        return {}
    names = {}
    for p in list((d.get("Peer") or {}).values()) + [d.get("Self") or {}]:
        if not isinstance(p, dict):
            continue
        for ip in p.get("TailscaleIPs") or []:
            names[ip] = p.get("HostName") or p.get("DNSName") or ip
    return names


def parse_tailnet_acl(netmap):
    """The packet filter of a `tailscale debug netmap` -> the rules that let a tailnet device in. A rule names the
    sources it lets in and the destinations (this machine's addresses, or `*`) and ports they may reach."""
    if not isinstance(netmap, dict) or "PacketFilter" not in netmap:
        return None
    rules = []
    for r in netmap.get("PacketFilter") or []:
        ports = []
        for d in r.get("Dsts") or []:
            p = d.get("Ports") or {}
            ports.append([int(p.get("First", 0)), int(p.get("Last", 65535))])
        rules.append({"ports": ports, "protos": list(r.get("IPProto") or []), "from": list(r.get("Srcs") or [])})
    return rules


def tailnet_lets_in(acl, proto, port):
    """The tailnet devices the access rules let reach this port, or None when the rules were not read (assume the
    tailnet can, as the address says). An empty list: no tailnet device can connect."""
    if acl is None:
        return None
    number = {"tcp": 6, "udp": 17}.get(proto)
    out = []
    for r in acl:
        if r["protos"] and number not in r["protos"]:
            continue
        if any(lo <= port <= hi for lo, hi in r["ports"]):
            out += [src for src in r["from"] if src not in out]
    return out


def apply_tailnet(row, acl):
    """A row the tailnet could reach by its address keeps the tailnet only when the access rules let a device in:
    a machine's access rules can let no device in (2026-11-06), so its ports were never open to the tailnet.
    Records the devices allowed in `tailnet_from`."""
    allowed = tailnet_lets_in(acl, row["proto"], row["port"])
    row["tailnet_from"] = allowed
    if allowed is None or allowed:
        return row
    if row["reach"] == "tailnet":
        row["reach"] = "machine"
    row["tailnet"] = False
    return row


def apply_firewall(row, fw, networks):
    """A row the firewall blocks from the internet keeps only what the firewall lets in: the tailnet when its
    interface is open (`Anywhere on tailscale0`), else nothing but the machine itself. A row an allow rule opens on a
    firewall that denies by default is `firewalled`. Marks `firewall`: "allows" when the firewall lets the internet in,
    "blocks" when it does not, None when no firewall was read."""
    if fw is None or fw.get("tool") != "ufw" or row["reach"] not in ("internet", "lan"):
        row["firewall"] = None
        return row
    if firewall_lets_in(fw, row["proto"], row["port"]):
        row["firewall"] = "allows"
        if fw.get("active") and fw.get("incoming") != "allow" and row["reach"] == "internet":
            row["reach"] = "firewalled"
        return row
    row["firewall"] = "blocks"
    tail = bool(networks.get("tailnet")) and firewall_lets_in(fw, row["proto"], row["port"], iface="tailscale0")
    row["reach"] = "tailnet" if tail and row.get("tailnet") else "machine"
    row["tailnet"] = False
    return row


def network_rows(sockets, networks, details=None, fw=None, acl=None):
    """The machine's sockets with who can connect to each, one row per port: `ss` and `lsof` print a socket bound on
    both IPv4 and IPv6 twice, and a browser opens a UDP socket per interface, which is one thing to fix, not twenty.
    The most exposed first, each group in port order."""
    rows = {}
    for row in sockets:
        reach, tailnet = reach_of(row.get("address"), networks)
        key = (row.get("proto"), row.get("port"), reach)
        have = rows.get(key)
        if have is None:
            have = rows[key] = {"proto": row.get("proto"), "port": row.get("port"), "addresses": [],
                                "process": row.get("process"), "pid": row.get("pid"), "reach": reach,
                                "tailnet": tailnet}
        if row.get("address") not in have["addresses"]:
            have["addresses"].append(row.get("address"))
        have["tailnet"] = have["tailnet"] or tailnet
        if not have["process"] and row.get("process"):
            have["process"], have["pid"] = row.get("process"), row.get("pid")
    for row in rows.values():
        apply_firewall(row, fw, networks)
        apply_tailnet(row, acl)
        row["info"] = process_info(row.get("pid"), details or {})
        if row["info"] and row["info"]["name"]:
            row["process"] = row["info"]["name"]
    return sorted(rows.values(), key=lambda r: (REACH_RANK[r["reach"]], r.get("port") or 0, r.get("proto") or ""))


def network_section(sockets, networks, ssh_text=None, ssh_source=None, details=None, fw=None, acl=None,
                    peers=None, os=None, connections=None):
    """One machine's Network section: the networks it is on, every listening port with who can connect to it, the
    two sshd settings with where they were read — or null where the machine has nothing to say about ssh — and, since
    collector#66, the connections it has going out."""
    from readers import sshd

    ssh = None if ssh_text is None else {"source": ssh_source, **sshd.read(ssh_text)[0]}
    return {"networks": networks, "firewall": fw, "tailnet_acl": acl, "tailnet_peers": peers or {}, "os": os,
            "sockets": network_rows(sockets, networks, details, fw, acl), "ssh": ssh,
            "connections": [] if connections is None else connections}


def os_name(os_release=None, sw_vers=None):
    """The machine's operating system and version, as a person says it: "macOS 27.2" from `sw_vers`, "Ubuntu 26.04.1
    LTS" from /etc/os-release's PRETTY_NAME. None when neither is there."""
    if sw_vers:
        name = re.search(r"ProductName:\s*(.+)", sw_vers)
        ver = re.search(r"ProductVersion:\s*(.+)", sw_vers)
        if name:
            return f"{name.group(1).strip()} {ver.group(1).strip()}".strip() if ver else name.group(1).strip()
    for line in (os_release or "").splitlines():
        if line.startswith("PRETTY_NAME="):
            return line.split("=", 1)[1].strip().strip('"') or None
    return None


def ss_info_counters(line):
    """(bytes sent, bytes received) out of the `ss -i` info line under a socket, or (None, None) when it carries
    neither — a socket that has not counted any traffic prints neither field."""
    found = {}
    for name in SS_INFO_FIELDS:
        match = re.search(rf"\b{name}:(\d+)", line or "")
        if match:
            found[name] = int(match.group(1))
    return (found.get("bytes_sent"), found.get("bytes_received"))


def parse_ss_established(text):
    """`ss -tnpi` output -> one row per established TCP connection: the remote end (address and port), the local end,
    and the process that owns it with the bytes sent and received on the socket, where the info line under it counts
    them (`bytes_scope` "socket": these are this socket's own). A connection in any other state (TIME-WAIT, SYN-SENT,
    CLOSE-WAIT) is not an established one and is skipped, and so is the header. `-p` shows the user's own processes
    without sudo, so a connection of another user's keeps its ends and no name."""
    out, last = [], None
    for line in (text or "").splitlines():
        if line[:1] in (" ", "\t"):
            sent, received = ss_info_counters(line)
            if last is not None:
                last["bytes_sent"], last["bytes_received"] = sent, received
            continue
        fields = line.split()
        if len(fields) < 5 or fields[0].upper() != "ESTAB":
            continue
        address, port = split_address(fields[4])
        if port is None:
            continue
        local_address, local_port = split_address(fields[3])
        owner = re.search(r'\("([^"]*)",pid=(\d+)', line)
        last = {"proto": "tcp", "address": address, "port": port, "local_address": local_address,
                "local_port": local_port, "process": owner.group(1) if owner else None,
                "pid": owner.group(2) if owner else None, "bytes_sent": None, "bytes_received": None,
                "bytes_scope": "socket"}
        out.append(last)
    return out


def parse_lsof_established(text):
    """`lsof -nP -iTCP -sTCP:ESTABLISHED` output -> the same rows as `parse_ss_established`, less the bytes: lsof
    counts none. The socket reads `local->remote` (`192.0.2.5:51234->198.51.100.1:443`), and the state lsof appends
    is not part of either end. A row that is not a connected socket is skipped. lsof cuts COMMAND to nine letters
    (and writes a space as `\\x20`), so the name here is a stand-in until `ps` gives the full one. lsof prints one
    line per file descriptor, and a process may hold one socket on two (ssh on fd 4 and fd 5), so a socket already
    read (same proto, both ends, pid) is read once."""
    out = []
    seen = set()
    for line in (text or "").splitlines():
        fields = line.split()
        if len(fields) < 3 or not fields[1].isdigit():
            continue
        proto = next((i for i, word in enumerate(fields) if word.lower() in ("tcp", "udp")), None)
        if proto is None or proto + 1 >= len(fields) or "->" not in fields[proto + 1]:
            continue
        local, _, remote = fields[proto + 1].partition("->")
        local_address, local_port = split_address(local)
        address, port = split_address(remote)
        if port is None:
            continue
        key = (fields[proto].lower(), local_address, local_port, address, port, fields[1])
        if key in seen:
            continue
        seen.add(key)
        out.append({"proto": fields[proto].lower(), "address": address, "port": port,
                    "local_address": local_address, "local_port": local_port,
                    "process": fields[0].replace("\\x20", " ").strip() or None, "pid": fields[1],
                    "bytes_sent": None, "bytes_received": None, "bytes_scope": None})
    return out


def parse_nettop(text):
    """`nettop -P -L 1 -n -J bytes_in,bytes_out` output -> pid -> (process name, bytes in, bytes out), the bytes a
    Mac counts per process, which lsof cannot give. nettop writes CSV: a header row (`,bytes_in,bytes_out,`), then
    one row per process, `name.pid,<in>,<out>,`. The pid is the part after the name's last dot (`python3.14.5696` is
    python3.14, pid 5696), and nettop cuts the name to 15 letters, so the join to lsof is on the pid. A line that is
    not such a row (the header, a blank tail) is skipped."""
    out = {}
    for line in (text or "").splitlines():
        fields = [f.strip() for f in line.split(",")]
        while fields and not fields[-1]:
            fields.pop()
        if len(fields) < 3:
            continue
        name, dot, pid = fields[0].rpartition(".")
        if not dot or not name or not pid.isdigit() or not (fields[1].isdigit() and fields[2].isdigit()):
            continue
        received, sent = int(fields[1]), int(fields[2])
        _, in_before, out_before = out.get(pid, (name, 0, 0))
        out[pid] = (name, in_before + received, out_before + sent)
    return out


def join_nettop(rows, per_process):
    """lsof's rows with the bytes nettop counted for their process. A Mac counts bytes per process, not per socket,
    so each row carries its process's total with `bytes_scope` "process": the page shows it as the process's total,
    and the page counts it once per pid however many connections that process has open (collector#66, a
    process with five connections once counted five times its bytes)."""
    if isinstance(per_process, str):
        per_process = parse_nettop(per_process)
    for row in rows:
        counted = per_process.get(str(row.get("pid") or ""))
        if counted:
            _, row["bytes_received"], row["bytes_sent"] = counted
            row["bytes_scope"] = "process"
    return rows


def ip_of(address):
    """An address as `ipaddress` reads it — brackets, a zone (`%en0`) and an IPv4-mapped IPv6 prefix taken off — or
    None for a text that is not an address."""
    a = (address or "").strip().strip("[]").split("%", 1)[0]
    try:
        ip = ipaddress.ip_address(a)
    except ValueError:
        return None
    return ip.ipv4_mapped if ip.version == 6 and ip.ipv4_mapped else ip


def is_lan_address(address):
    """True when an address is another device on this machine's own local network: a private one (RFC 1918, IPv6's
    unique-local range, the link-local ranges). Loopback (this machine itself), a Tailscale address (another
    machine, but not one on this network — its fd7a:115c:a1e0::/48 is inside the unique-local range) and a public
    address are not: an AirPlay probe from a phone is, and a server on the internet is not."""
    ip = ip_of(address)
    return bool(ip) and is_private(ip) and not in_tailnet(ip)


def is_loopback(address):
    """True for this machine talking to itself (127.0.0.0/8, ::1): never a destination, never a knock."""
    ip = ip_of(address)
    return bool(ip) and ip.is_loopback


def connections_read(*, rows=None, sockets=None, details=None):
    """This machine's connections going out (collector#66), and the knocks that reached it. A connection whose local
    port is a TCP port this machine listens on was accepted, not made: it is not going anywhere, so it is left out —
    except when its other end is another device on the local network, which is the knock the page flags (`inbound`:
    an AirPlay probe, a dev server someone on the Wi-Fi found). A connection to this machine itself (a loopback peer)
    is never a destination and is left out too: a quiet machine had 14 marks a minute from its own browser talking to
    its own dev server. The process name is the full one `ps` gives (`details`), where it has the pid. Inbound first,
    then by process, address and port, so a read is stable between two reads.

    `rows`, `sockets` and `details` are the reads a caller hands in. They are named by keyword on purpose: the first
    two are both lists of socket rows, and a positional call handed the listening sockets in as the connections once
    (collector#66, caught on the live page).
    """
    rows = [] if rows is None else rows
    listening = {row.get("port") for row in ([] if sockets is None else sockets)
                 if (row.get("proto") or "tcp").startswith("tcp")}
    out = []
    for row in rows:
        if is_loopback(row.get("address")):
            continue
        accepted = row.get("local_port") in listening
        if accepted and not is_lan_address(row.get("address")):
            continue
        row = dict(row, inbound=accepted)
        d = (details or {}).get(str(row.get("pid") or ""))
        if d and file_name(d.get("path")):
            row["process"] = file_name(d["path"])
        out.append(row)
    return sorted(out, key=lambda r: (not r["inbound"], r.get("process") or "", r.get("address") or "",
                                      r.get("port") or 0))


def read(texts, now=None):
    """One machine's Network section from the text its tools printed, and why it could not be read.

    `texts` holds what the commands printed, any of:
      addresses            the machine's (interface, address) pairs from `interface_addresses`
      ss_listen            `ss -tulnp` output on Linux
      lsof_listen          `lsof -nP -iTCP -sTCP:LISTEN` and `lsof -nP -iUDP` output elsewhere
      ss_established       `ss -tnpi` output on Linux
      lsof_established     `lsof -nP -iTCP -sTCP:ESTABLISHED` output elsewhere
      nettop               `nettop -P -L 1 -n -J bytes_in,bytes_out` output on a Mac
      ps / ps_args         `ps -axo pid=,ppid=,user=,etime=,comm=` and `ps -axo pid=,args=` output
      ssh_text, ssh_source the sshd settings and where they were read
      firewall             the firewall reader's answer
      netmap               `tailscale debug netmap` output
      tailnet_status       `tailscale status --json` output
      sw_vers, os_release  the machine's operating system text
    """
    texts = texts or {}
    sockets = parse_ss(texts.get("ss_listen") or "") if "ss_listen" in texts else parse_lsof(texts.get("lsof_listen") or "")
    if "ss_established" in texts:
        rows = parse_ss_established(texts.get("ss_established") or "")
    else:
        rows = join_nettop(parse_lsof_established(texts.get("lsof_established") or ""),
                           parse_nettop(texts.get("nettop") or ""))
    details = ps_details(texts.get("ps") or "", texts.get("ps_args"))
    addresses = texts.get("addresses") or []
    networks = machine_networks(addresses)
    acl = None
    if texts.get("netmap"):
        try:
            acl = parse_tailnet_acl(json.loads(texts["netmap"]))
        except ValueError:
            acl = None
    peers = tailnet_peers(texts.get("tailnet_status"))
    os = os_name(os_release=texts.get("os_release"), sw_vers=texts.get("sw_vers"))
    connections = connections_read(rows=rows, sockets=sockets, details=details)
    section = network_section(sockets, networks, ssh_text=texts.get("ssh_text"), ssh_source=texts.get("ssh_source"),
                              details=details, fw=texts.get("firewall"), acl=acl, peers=peers, os=os,
                              connections=connections)
    if not texts:
        return section, "no network tool printed anything"
    return section, None
