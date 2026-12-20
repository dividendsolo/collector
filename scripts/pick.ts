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

function fit(text: string, room: number): string {
  const chars = Array.from(text);
  if (chars.length <= room) return text;
  return `${chars.slice(0, Math.max(1, room - 1)).join("")}…`;
}

const HINT_LINES = 3;

const nameOf = (label: string) => label.split(": ")[0];
const detailOf = (label: string) => {
  const at = label.indexOf(": ");
  return at < 0 ? "" : label.slice(at + 2);
};

function wrap(text: string, room: number, most: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (Array.from(next).length <= room) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = fit(word, room);
  }
  if (line) lines.push(line);
  if (lines.length > most) {
    const kept = lines.slice(0, most);
    kept[most - 1] = fit(`${kept[most - 1]} …`, room);
    return kept;
  }
  return lines;
}

let drawn = 0;
let topOf = 0;

function draw(out: tty.WriteStream, mode: Mode, options: Option[], at: number, first: boolean): void {
  const width = Math.max(20, out.columns || 80);
  const height = Math.max(8, out.rows || 24);
  const room = width - (mode === "many" ? 7 : 5) - 1;
  const hints = options.some((o) => detailOf(o.label));
  const fixed = 1 + (hints ? HINT_LINES : 0) + 2 + 2;
  const shown = Math.min(options.length, Math.max(3, height - fixed));
  if (at < topOf) topOf = at;
  if (at >= topOf + shown) topOf = at - shown + 1;
  topOf = Math.max(0, Math.min(topOf, options.length - shown));
  const above = topOf;
  const below = options.length - topOf - shown;
  const lines: string[] = [];
  if (options.length > shown) lines.push(`${CLEAR_LINE}    ${DIM}${above ? `↑ ${above} more` : ""}${RESET}`);
  for (let i = topOf; i < topOf + shown; i++) {
    const o = options[i];
    const here = i === at;
    const pointer = here ? `${CYAN}❯${RESET}` : " ";
    const box = mode === "many" ? `${o.ticked ? `${CYAN}◉${RESET}` : "◯"} ` : "";
    const text = fit(nameOf(o.label), room);
    const label = here ? `${BOLD}${text}${RESET}` : text;
    lines.push(`${CLEAR_LINE}  ${pointer} ${box}${label}`);
  }
  if (options.length > shown) lines.push(`${CLEAR_LINE}    ${DIM}${below ? `↓ ${below} more` : ""}${RESET}`);
  if (hints) {
    const hint = wrap(detailOf(options[at].label), width - 5, HINT_LINES);
    for (let i = 0; i < HINT_LINES; i++) lines.push(`${CLEAR_LINE}    ${DIM}${hint[i] ?? ""}${RESET}`);
  }
  lines.push(
    `${CLEAR_LINE}  ${DIM}${fit(mode === "many" ? "↑↓ to move, Space to tick, Enter to confirm" : "↑↓ to move, Enter to pick", width - 3)}${RESET}`,
  );
  if (!first && drawn) out.write(`${ESC}${drawn}A\r`);
  out.write(`${lines.join("\n")}\n`);
  drawn = lines.length;
}

function answered(out: tty.WriteStream, mode: Mode, options: Option[], at: number): void {
  out.write(`${ESC}${drawn}A\r`);
  for (let i = 0; i < drawn; i++) out.write(`${CLEAR_LINE}\n`);
  out.write(`${ESC}${drawn}A\r`);
  const chosen =
    mode === "one"
      ? nameOf(options[at].label)
      : options
          .filter((o) => o.ticked)
          .map((o) => nameOf(o.label))
          .join(", ") || "none";
  out.write(`${CLEAR_LINE}${DIM}  ${fit(chosen, Math.max(20, out.columns || 80) - 3)}${RESET}\n`);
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
      answered(out, mode, options, at);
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
