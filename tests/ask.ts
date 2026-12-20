import { execFileSync } from "node:child_process";
import path from "node:path";

const ROOT = process.cwd();

export interface Answer {
  value: any;
  reason: string | null;
}

export function ask(reader: string, input: Record<string, unknown> = {}): Answer {
  const out = execFileSync("python3", [path.join(ROOT, "tests", "snapshot-readers.driver.py")], {
    cwd: ROOT,
    input: JSON.stringify({ reader, ...input }),
    encoding: "utf8",
  });
  return JSON.parse(out) as Answer;
}

export function read(reader: string, input: Record<string, unknown> = {}): any {
  return ask(reader, input).value;
}

export function textsOf(files: Record<string, { content: string }>): string[] {
  return Object.keys(files)
    .sort()
    .map((name) => files[name].content);
}
