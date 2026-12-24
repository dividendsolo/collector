import { cleanError } from "../reasons";

export type Fact = [string, string];

const RED_MAIN = "<!-- foreman:red-main ";
const SHOWN = 8;

const FAILED_TEST = [
  /^(?:FAILED|ERROR) (\S+::.+?)(?: - .*)?$/,
  /^\s*FAIL\s+(.+?)\s*$/,
  /^\s*✖ (?!failing tests:)(.+?)(?: \([\d.]+m?s\))?$/,
  /^\s*not ok \d+ - (.+?)\s*$/,
];
const FAILED_STEP = /^- `([^`]+)`: FAILED/;
const ERROR_LINE = /\b(?:error|fail(?:ed|s)?|cannot|missing|not installed|no such|timed out)\b/i;

const STEPS: [RegExp, string][] = [
  [/\btypecheck\b/, "typecheck"],
  [/\blint\b/, "lint"],
  [/\bbuild\b/, "build"],
  [/\b(?:tests?|pytest|vitest|bin\/ci)\b/, "tests"],
];
const stepName = (command: string) => STEPS.find(([pattern]) => pattern.test(command))?.[1] ?? command.slice(0, 80);

function fenced(text: string): string[] {
  const lines: string[] = [];
  let open = false;
  for (const line of text.replace(/\r/g, "").split("\n")) {
    if (/^`{3,}/.test(line.trim())) open = !open;
    else if (open) lines.push(line);
  }
  return lines;
}

function failuresIn(text: string): Fact[] {
  const output = fenced(text);
  const tests = new Set<string>();
  for (const line of output) {
    const name = FAILED_TEST.map((pattern) => pattern.exec(line)?.[1]).find(Boolean);
    if (name) tests.add(name);
  }
  if (tests.size) {
    const names = [...tests];
    const facts = names.slice(0, SHOWN).map((name): Fact => ["Failed", name]);
    return names.length > SHOWN ? [...facts, ["Failed", `and ${names.length - SHOWN} more`]] : facts;
  }
  const step = text
    .split("\n")
    .map((line) => FAILED_STEP.exec(line)?.[1])
    .find(Boolean);
  const said = output.map((line) => line.trim()).filter(Boolean);
  const error = said.find((line) => ERROR_LINE.test(line)) ?? said.at(-1);
  return [
    ...(step ? [["Failed", stepName(step)] as Fact] : []),
    ...(error ? [["Error", cleanError(error).slice(0, 300)] as Fact] : []),
  ];
}

export function gateFailures(body: string, comments: { at: string; body: string }[]): Fact[] {
  if (!body.includes(RED_MAIN)) return [];
  const newest = comments
    .filter((c) => c.body.includes("## Verify gate: FAILED"))
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((c) => c.body);
  for (const text of [...newest, body]) {
    const facts = failuresIn(text);
    if (facts.length) return facts;
  }
  return [["Failed", "the foreman saved no error, so the failing check is unknown"]];
}
