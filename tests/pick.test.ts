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
  "import os, pty, sys, time, select",
  "keys = sys.argv[1].encode().decode('unicode_escape').encode('latin-1')",
  "pid, fd = pty.fork()",
  "if pid == 0:",
  "  out = os.open(sys.argv[2], os.O_WRONLY | os.O_CREAT | os.O_TRUNC)",
  "  os.dup2(out, 1)",
  "  os.execvp(sys.argv[3], sys.argv[3:])",
  "screen = b''",
  "def drain(t):",
  "  global screen",
  "  end = time.time() + t",
  "  while time.time() < end:",
  "    r, _, _ = select.select([fd], [], [], 0.05)",
  "    if fd in r:",
  "      try: d = os.read(fd, 4096)",
  "      except OSError: return",
  "      if not d: return",
  "      screen += d",
  "drain(1.5)",
  "for k in keys:",
  "  os.write(fd, bytes([k]))",
  "  drain(0.15)",
  "drain(1.0)",
  "_, st = os.waitpid(pid, 0)",
  "sys.stdout.write(screen.decode(errors='replace'))",
  "sys.exit(os.WEXITSTATUS(st) if os.WIFEXITED(st) else 1)",
].join("\n");

function pick(args: string[], keys: string) {
  const out = path.join(require("node:os").tmpdir(), `collector-pick-${process.pid}-${Math.random()}.txt`);
  const escaped = keys.split(String.fromCharCode(27)).join("\\x1b").split("\r").join("\\r");
  const r = spawnSync("python3", ["-c", KEYS_IN_A_TERMINAL, escaped, out, BUN, PICK, ...args], {
    encoding: "utf8",
    timeout: 20_000,
  });
  const fs = require("node:fs");
  const answer = fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "";
  return { code: r.status, screen: r.stdout, answer };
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
});
