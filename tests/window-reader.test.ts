import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { windowReader } from "@/lib/server/window-place";
import { timingException } from "./timing-exception";

const dir = mkdtempSync(path.join(tmpdir(), "window-reader-"));
const starts = path.join(dir, "starts");
const fake = path.join(dir, "fake-reader.js");
writeFileSync(
  fake,
  [
    'const fs = require("node:fs");',
    `fs.appendFileSync(${JSON.stringify(starts)}, "start\\n");`,
    "let n = 0;",
    'process.stdin.on("data", (chunk) => {',
    '  for (const line of chunk.toString().split("\\n").filter(Boolean)) {',
    "    n += 1;",
    '    if (line === "die") process.exit(0);',
    '    process.stdout.write(JSON.stringify({ screens: [], windows: [{ app: "App" + n, x: 0, y: 0, width: 1, height: 1 }] }) + "\\n");',
    "  }",
    "});",
  ].join("\n"),
);

const startCount = () => readFileSync(starts, "utf8").split("\n").filter(Boolean).length;
const command = { file: process.execPath, args: [fake] };

describe("windowReader", () => {
  let stop: () => void = () => {};
  afterEach(() => {
    stop();
    writeFileSync(starts, "");
  });

  it("answers many reads from one process, so WindowServer sees one client and not one a second", async () => {
    writeFileSync(starts, "");
    const reader = windowReader({ command });
    stop = reader.stop;
    const reads = [];
    for (let i = 0; i < 5; i++) reads.push(await reader.read());
    expect(reads.map((r) => r?.windows[0]?.app)).toEqual(["App1", "App2", "App3", "App4", "App5"]);
    expect(startCount()).toBe(1);
  });

  it("starts a new process when the old one has ended", async () => {
    writeFileSync(starts, "");
    const reader = windowReader({ command });
    stop = reader.stop;
    expect((await reader.read())?.windows[0]?.app).toBe("App1");
    reader.stop();
    expect((await reader.read())?.windows[0]?.app).toBe("App1");
    expect(startCount()).toBe(2);
  });

  it("ends its process after it sits idle", async () => {
    writeFileSync(starts, "");
    const reader = windowReader({
      command,
      idleMs: 1000 * timingException(0.05, "time limit", "the reader has to sit idle for the limit"),
    });
    stop = reader.stop;
    await reader.read();
    await vi.waitFor(() => expect(reader.running()).toBe(false), { timeout: 5_000, interval: 10 });
  });
});
