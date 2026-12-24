import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const PICK = path.join(ROOT, "scripts", "pick.ts");
const BUN = spawnSync("which", ["bun"], { encoding: "utf8" }).stdout.trim();

const DOWN = "\x1b[B";
const UP = "\x1b[A";
const SPACE = " ";
const ENTER = "\r";

const KEYS_IN_A_TERMINAL = [
  "import os, pty, re, sys, time, select, fcntl, termios, struct",
  "keys = re.findall(rb'\\x1b\\[[A-D]|.', sys.argv[1].encode().decode('unicode_escape').encode('latin-1'), re.S)",
  "cols = int(os.environ.get('PICK_COLS', '200'))",
  "rows = int(os.environ.get('PICK_ROWS', '50'))",
  "pid, fd = pty.fork()",
  "if pid == 0:",
  "  fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))",
  "  out = os.open(sys.argv[2], os.O_WRONLY | os.O_CREAT | os.O_TRUNC)",
  "  os.dup2(out, 1)",
  "  os.execvp(sys.argv[3], sys.argv[3:])",
  "screen = b''",
  "ended = False",
  "def wait_for(what, ready):",
  "  global screen, ended",
  "  limit = time.monotonic() + 5",
  "  while not ready():",
  "    if ended: sys.exit(f'the menu ended before {what}')",
  "    if time.monotonic() > limit: sys.exit(f'waited 5 s for {what}')",
  "    if not select.select([fd], [], [], 0.01)[0]: continue",
  "    try: d = os.read(fd, 4096)",
  "    except OSError: d = b''",
  "    ended = not d",
  "    screen += d",
  "draws = lambda: len(re.findall(rb'to move[^\\n]*\\n', screen))",
  "raw = lambda: not termios.tcgetattr(fd)[3] & termios.ICANON",
  "wait_for('the first draw', lambda: draws() > 0)",
  "wait_for('the menu to read keys', raw)",
  "for k in keys:",
  "  before = draws()",
  "  os.write(fd, k)",
  "  if k not in (b'\\r', b'\\x03'): wait_for(f'the redraw after {k}', lambda: draws() > before)",
  "wait_for('the menu to end', lambda: ended)",
  "_, st = os.waitpid(pid, 0)",
  "sys.stdout.write(screen.decode(errors='replace'))",
  "sys.exit(os.WEXITSTATUS(st) if os.WIFEXITED(st) else 1)",
].join("\n");

function screenOf(raw: string, cols: number, height = 1000): string[] {
  const lines: string[][] = [[]];
  let row = 0;
  let col = 0;
  let top = 0;
  const down = () => {
    row++;
    while (lines.length <= row) lines.push([]);
    if (row - top >= height) top = row - height + 1;
  };
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "\x1b" && raw[i + 1] === "[") {
      let j = i + 2;
      while (j < raw.length && !/[A-Za-z]/.test(raw[j])) j++;
      const n = Number.parseInt(raw.slice(i + 2, j).replace("?", ""), 10);
      const cmd = raw[j];
      if (cmd === "A") row = Math.max(top, row - (Number.isNaN(n) ? 1 : n));
      if (cmd === "K") lines[row] = [];
      i = j;
      continue;
    }
    if (ch === "\r") col = 0;
    else if (ch === "\n") {
      down();
      col = 0;
    } else {
      if (col >= cols) {
        down();
        col = 0;
      }
      lines[row][col++] = ch;
    }
  }
  return lines.map((r) =>
    Array.from(r, (c) => c ?? " ")
      .join("")
      .trimEnd(),
  );
}

function pick(args: string[], keys: string, cols = 200, rows = 50) {
  const out = path.join(require("node:os").tmpdir(), `collector-pick-${process.pid}-${Math.random()}.txt`);
  const escaped = keys.split(String.fromCharCode(27)).join("\\x1b").split("\r").join("\\r");
  const r = spawnSync("python3", ["-S", "-c", KEYS_IN_A_TERMINAL, escaped, out, BUN, PICK, ...args], {
    env: { ...process.env, PICK_COLS: String(cols), PICK_ROWS: String(rows) },
    encoding: "utf8",
    timeout: 20_000,
  });
  const fs = require("node:fs");
  const answer = fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "";
  return { code: r.status, screen: r.stdout, answer, lines: screenOf(r.stdout, cols, rows) };
}

describe("scripts/pick.ts: a vertical menu the install draws for every question with options", () => {
  it("picks one option with the arrow keys and Enter, and writes its value", () => {
    const r = pick(
      [
        "one",
        "Where do the cards live?",
        "local=A card store on this Mac",
        "github=GitHub issues",
        "server=A card store on a server",
      ],
      DOWN + DOWN + UP + ENTER,
    );
    expect(r.code).toBe(0);
    expect(r.answer).toBe("github");
    expect(r.screen).toContain("Where do the cards live?");
    expect(r.screen).toContain("A card store on this Mac");
    expect(r.screen).toContain("GitHub issues");
  });

  it("starts on the option named by --default, so Enter alone keeps it", () => {
    const r = pick(
      ["one", "Where do the cards live?", "--default", "server", "local=On this Mac", "server=On a server"],
      ENTER,
    );
    expect(r.answer).toBe("server");
  });

  it("ticks and unticks with Space in a many menu, starting from the ticked ones, and writes the ticked values", () => {
    const r = pick(
      ["many", "Show usage from your AI providers?", "+anthropic=Claude subscription", "+nous=Nous", "minimax=MiniMax"],
      SPACE + DOWN + DOWN + SPACE + ENTER,
    );
    expect(r.code).toBe(0);
    expect(r.answer.trim().split(/\s+/)).toEqual(["nous", "minimax"]);
  });

  it("writes nothing for a many menu with every tick taken off", () => {
    const r = pick(["many", "Which sites?", "+a=a.example.com"], SPACE + ENTER);
    expect(r.code).toBe(0);
    expect(r.answer.trim()).toBe("");
  });

  it("does not move past the first or the last option", () => {
    const r = pick(["one", "Pick", "a=A", "b=B"], UP + UP + DOWN + DOWN + DOWN + ENTER);
    expect(r.answer).toBe("b");
  });

  it("names the keys under the menu", () => {
    expect(pick(["one", "Pick", "a=A", "b=B"], ENTER).screen).toMatch(/Enter/);
    expect(pick(["many", "Pick", "a=A", "b=B"], ENTER).screen).toMatch(/Space/);
  });

  it("exits 130 on Ctrl-C, so the install stops instead of taking an answer", () => {
    const r = pick(["one", "Pick", "a=A", "b=B"], "\x03");
    expect(r.code).toBe(130);
    expect(r.answer).toBe("");
  });

  it("refuses a menu with no options", () => {
    const r = spawnSync(BUN, [PICK, "one", "Pick"], { encoding: "utf8" });
    expect(r.status).not.toBe(0);
  });

  it("in a narrow terminal, options that wrap onto several lines still redraw in place: each one shows once", () => {
    const long = (name: string) =>
      `${name}=${name}: Collector reads the login in the macOS Keychain, to show the 5-hour and weekly usage; nothing is copied.`;
    const r = pick(
      ["many", "Show usage?", long("Claude"), long("Nous"), long("MiniMax"), long("Kimi")],
      `${DOWN}${DOWN}${DOWN}${UP}${UP}${ENTER}`,
      50,
    );
    expect(r.code).toBe(0);
    for (const name of ["Claude", "Nous", "MiniMax", "Kimi"])
      expect(
        r.lines.filter((l) => l.includes(`${name}: Collector`)).length,
        `${name} on screen: ${r.lines.join("\n")}`,
      ).toBeLessThanOrEqual(1);
  });

  it("shows each option's name on one line, and the highlighted option's detail under the list", () => {
    const r = pick(
      [
        "many",
        "Show usage?",
        "+claude=Claude subscription: Collector reads the Claude Code login in the macOS Keychain.",
        "nous=Nous: Collector reads the Nous portal credits.",
      ],
      `${DOWN}${ENTER}`,
      60,
    );
    expect(r.code).toBe(0);
    expect(r.screen).toContain("Collector reads the Nous portal credits.");
    expect(r.lines.some((l) => /◉ Claude subscription$/.test(l) || l.endsWith("Claude subscription"))).toBe(true);
  });

  it("with more options than the terminal has rows, shows a window that scrolls with the arrow: each option shows at most once", () => {
    const repos = Array.from(
      { length: 40 },
      (_, i) => `repo-${String(i).padStart(2, "0")}=octo/repo-${String(i).padStart(2, "0")}`,
    );
    const r = pick(
      ["many", "Which repos are products?", ...repos],
      `${DOWN.repeat(30)}${SPACE}${UP.repeat(5)}${ENTER}`,
      80,
      20,
    );
    expect(r.code).toBe(0);
    expect(r.answer.trim()).toBe("repo-30");
    for (let i = 0; i < 40; i++) {
      const name = `octo/repo-${String(i).padStart(2, "0")}`;
      expect(r.lines.filter((l) => l.includes(name)).length, `${name}: ${r.lines.join("\n")}`).toBeLessThanOrEqual(1);
    }
    expect(r.screen).toMatch(/more/);
  });
});
