import fs from "node:fs";
import tty from "node:tty";

type Mode = "one" | "many";
type Option = { value: string; label: string; ticked: boolean };

const ESC = "\x1b[";
const HIDE = `${ESC}?25l`;
const SHOW = `${ESC}?25h`;
const BOLD = `${ESC}1m`;
const DIM = `${ESC}2m`;
const CYAN = `${ESC}36m`;
const RESET = `${ESC}0m`;
const CLEAR_LINE = `${ESC}2K`;

const fail = (why: string): never => {
  process.stderr.write(`pick: ${why}\n`);
  process.exit(2);
};

function parse(argv: string[]): { mode: Mode; question: string; start: string | null; options: Option[] } {
  const [mode, question, ...rest] = argv;
  if (mode !== "one" && mode !== "many") fail("the first argument is one or many");
  if (!question) fail("the second argument is the question");
  let start: string | null = null;
  const options: Option[] = [];
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--default") {
      start = rest[++i] ?? null;
      continue;
    }
    const raw = rest[i].startsWith("+") ? rest[i].slice(1) : rest[i];
    const at = raw.indexOf("=");
    const value = at < 0 ? raw : raw.slice(0, at);
    const label = at < 0 ? raw : raw.slice(at + 1);
    options.push({ value, label, ticked: rest[i].startsWith("+") });
  }
  if (!options.length) fail("a menu needs at least one option");
  return { mode: mode as Mode, question: question as string, start, options };
}

function draw(out: tty.WriteStream, mode: Mode, options: Option[], at: number, first: boolean): void {
  const lines = options.map((o, i) => {
    const here = i === at;
    const pointer = here ? `${CYAN}❯${RESET}` : " ";
    const box = mode === "many" ? `${o.ticked ? `${CYAN}◉${RESET}` : "◯"} ` : "";
    const label = here ? `${BOLD}${o.label}${RESET}` : o.label;
    return `${CLEAR_LINE}  ${pointer} ${box}${label}`;
  });
  const keys =
    mode === "many"
      ? `${CLEAR_LINE}  ${DIM}↑↓ to move, Space to tick, Enter to confirm${RESET}`
      : `${CLEAR_LINE}  ${DIM}↑↓ to move, Enter to pick${RESET}`;
  if (!first) out.write(`${ESC}${options.length + 1}A\r`);
  out.write(`${[...lines, keys].join("\n")}\n`);
}

function answered(out: tty.WriteStream, question: string, mode: Mode, options: Option[], at: number): void {
  out.write(`${ESC}${options.length + 1}A\r`);
  for (let i = 0; i <= options.length; i++) out.write(`${CLEAR_LINE}\n`);
  out.write(`${ESC}${options.length + 1}A\r`);
  const chosen =
    mode === "one"
      ? options[at].label
      : options
          .filter((o) => o.ticked)
          .map((o) => o.label)
          .join(", ") || "none";
  out.write(`${CLEAR_LINE}${DIM}  ${chosen}${RESET}\n`);
  void question;
}

function main(): void {
  const { mode, question, start, options } = parse(process.argv.slice(2));
  let fd: number;
  try {
    fd = fs.openSync("/dev/tty", "r+");
  } catch {
    fail("no terminal to draw the menu in");
  }
  const input = new tty.ReadStream(fd!);
  const out = new tty.WriteStream(fd!);
  let at = Math.max(
    0,
    options.findIndex((o) => o.value === start),
  );
  const finish = (code: number, answer: string | null) => {
    input.setRawMode(false);
    out.write(SHOW);
    if (answer !== null) process.stdout.write(answer);
    input.destroy();
    process.exit(code);
  };
  out.write(`${BOLD}${question}${RESET}\n${HIDE}`);
  draw(out, mode, options, at, true);
  input.setRawMode(true);
  let pending = "";
  const keysIn = (text: string): string[] => {
    pending += text;
    const keys: string[] = [];
    while (pending) {
      if (pending.startsWith("\x1b")) {
        const arrow = pending.slice(0, 3);
        if (arrow.length === 3 && arrow.startsWith(ESC) && "ABCD".includes(arrow[2])) {
          keys.push(arrow);
          pending = pending.slice(3);
          continue;
        }
        if (pending.length < 3 && "\x1b[".startsWith(pending)) break;
        pending = pending.slice(1);
        continue;
      }
      keys.push(pending[0]);
      pending = pending.slice(1);
    }
    return keys;
  };
  input.on("data", (chunk: Buffer) => {
    for (const key of keysIn(chunk.toString("utf8"))) press(key);
  });
  const press = (key: string) => {
    if (key === "\x03") {
      out.write("\n");
      finish(130, null);
    } else if (key === `${ESC}A` || key === "k") {
      at = Math.max(0, at - 1);
    } else if (key === `${ESC}B` || key === "j") {
      at = Math.min(options.length - 1, at + 1);
    } else if (key === " " && mode === "many") {
      options[at].ticked = !options[at].ticked;
    } else if (key === "\r" || key === "\n") {
      answered(out, question, mode, options, at);
      const answer =
        mode === "one"
          ? options[at].value
          : options
              .filter((o) => o.ticked)
              .map((o) => o.value)
              .join(" ");
      finish(0, answer);
      return;
    } else {
      return;
    }
    draw(out, mode, options, at, false);
  };
}

main();
