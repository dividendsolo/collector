import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();

export interface Answer {
  value: any;
  reason: string | null;
}

export interface Entry {
  content?: string;
  mtime?: string;
}

export const ask = (reader: string, input: Record<string, unknown> = {}): Answer => {
  const out = execFileSync("python3", [path.join(ROOT, "tests", "snapshot-readers.driver.py")], {
    cwd: ROOT,
    input: JSON.stringify({ reader, ...input }),
    encoding: "utf8",
  });
  return JSON.parse(out) as Answer;
};

export const read = (reader: string, input: Record<string, unknown> = {}): any => ask(reader, input).value;

export const folder = (files: Record<string, Entry> = {}, sub = ".hermes"): string => {
  const home = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "collector-ask-")), sub);
  fs.mkdirSync(home, { recursive: true });
  for (const [rel, entry] of Object.entries(files)) {
    const file = path.join(home, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, entry.content ?? "");
    if (entry.mtime) fs.utimesSync(file, new Date(entry.mtime), new Date(entry.mtime));
  }
  return home;
};
