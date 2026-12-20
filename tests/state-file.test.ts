import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readStateFile, refuseStateFile, StateFileError, saveStateFile, saveStateText } from "@/lib/server/state-file";

const temp = (name: string) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const made = (name: string) => {
  const dir = temp(name);
  dirs.push(dir);
  return dir;
};

describe("a hand-kept state file (collector#31)", () => {
  it("reads a missing file as missing, so its list starts from its own default", () => {
    const file = path.join(made("collector-state-missing-"), "inbox.json");
    expect(readStateFile(file).found).toBe(false);
  });

  it("reads a saved file back as the value it holds, and makes the folder on the way", () => {
    const dir = made("collector-state-save-");
    const file = path.join(dir, "nested", "briefs.json");
    saveStateFile(file, { archived: {}, read: {} });
    expect(readStateFile(file)).toEqual({ found: true, value: { archived: {}, read: {} } });
  });

  it("saves through a link and keeps the link, leaving no temp file either side", () => {
    const dir = made("collector-state-link-");
    const real = path.join(dir, "real");
    const work = path.join(dir, "worktree");
    fs.mkdirSync(real);
    fs.mkdirSync(work);
    const held = path.join(real, "proposals.json");
    fs.writeFileSync(held, "[]\n");
    const link = path.join(work, "proposals.json");
    fs.symlinkSync(held, link);

    saveStateFile(link, [{ id: "one" }]);

    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(JSON.parse(fs.readFileSync(held, "utf8"))).toEqual([{ id: "one" }]);
    expect(fs.readdirSync(work)).toEqual(["proposals.json"]);
    expect(fs.readdirSync(real)).toEqual(["proposals.json"]);
  });

  it("saves plain text through the same temp file and rename", () => {
    const dir = made("collector-state-text-");
    const file = path.join(dir, "saved-email.txt");
    saveStateText(file, "the message as it arrived");
    expect(fs.readFileSync(file, "utf8")).toBe("the message as it arrived");
    expect(fs.readdirSync(dir)).toEqual(["saved-email.txt"]);
  });

  it("saves a secret file at the mode it asks for, leaving no temp file", () => {
    const dir = made("collector-state-mode-");
    const file = path.join(dir, ".env");
    fs.writeFileSync(file, "OLD=1\n", { mode: 0o644 });
    saveStateText(file, "KEY=value\n", 0o600);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(file, "utf8")).toBe("KEY=value\n");
    expect(fs.readdirSync(dir)).toEqual([".env"]);
  });

  it("refuses a file that does not parse, names it, and leaves its bytes as they were", () => {
    const dir = made("collector-state-broken-");
    const file = path.join(dir, "config.json");
    fs.writeFileSync(file, "{nope");
    let thrown: unknown;
    try {
      readStateFile(file);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(StateFileError);
    expect((thrown as Error).message).toContain(file);
    expect((thrown as Error).message).toContain("nothing was written");
    expect(fs.readFileSync(file, "utf8")).toBe("{nope");
    expect(fs.readdirSync(dir)).toEqual(["config.json"]);
  });

  it("refuses a file it cannot read, naming it", () => {
    const dir = made("collector-state-dir-");
    let thrown: unknown;
    try {
      readStateFile(dir);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(StateFileError);
    expect((thrown as Error).message).toContain(dir);
    expect((thrown as Error).message).toContain("nothing was written");
  });

  it("refuses a shape the list does not keep, with the file, the reason and nothing written", () => {
    expect(() => refuseStateFile("/state/proposals.json", "is not a list; fix it by hand")).toThrow(
      "/state/proposals.json is not a list; fix it by hand, nothing was written",
    );
  });
});
