import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();

export interface Answer {
  value: any;
  reason: string | null;
}

export function ask(reader: string, input: Record<string, unknown> = {}): Answer {
  const out = execFileSync("python3", ["-S", path.join(ROOT, "tests", "snapshot-readers.driver.py")], {
    cwd: ROOT,
    input: JSON.stringify({ reader, ...input }),
    encoding: "utf8",
  });
  return JSON.parse(out) as Answer;
}

export function read(reader: string, input: Record<string, unknown> = {}): any {
  return ask(reader, input).value;
}

export interface Fixture {
  content?: string;
  mtime?: number;
  link?: string;
  fifo?: boolean;
}

export function folder(files: Record<string, Fixture>, sub = ""): string {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "collector-reads-"));
  const dir = sub ? path.join(base, sub) : base;
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, spec] of Object.entries(files)) {
    const file = path.resolve(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (spec.link !== undefined) {
      const target = path.join(base, "outside-the-folder");
      fs.writeFileSync(target, spec.link);
      fs.symlinkSync(target, file);
      continue;
    }
    if (spec.fifo) {
      execFileSync("mkfifo", [file]);
      continue;
    }
    fs.writeFileSync(file, spec.content ?? "");
    if (spec.mtime !== undefined) fs.utimesSync(file, spec.mtime, spec.mtime);
  }
  return dir;
}

export function textsOf(files: Record<string, { content: string }>): string[] {
  return Object.keys(files)
    .sort()
    .map((name) => files[name].content);
}
