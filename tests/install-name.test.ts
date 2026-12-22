import { describe, expect, it, vi } from "vitest";
import { badConfigValues } from "@/lib/server/config";
import { parseEnv } from "@/lib/server/env";
import { frameWorld, read } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks for the user's first name (collector#22)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const prompt = "Collector shows your name in the Inbox and on every card it moves. Your first name?";

  it("asks for the first name and saves it where the Inbox, the card moves and collect.py read it", () => {
    const w = frameWorld(answers, "ada\n", undefined, { name: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(prompt);
    expect(parseEnv(w.env()).COLLECTOR_OWNER).toBe("ada");
    expect(w.stdout).toContain("Your name: ada");
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("takes the Mac account's first name on Enter", () => {
    const w = frameWorld(answers, "\n", undefined, { account: "Ada Lovelace", name: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(`${prompt} [Ada]`);
    expect(parseEnv(w.env()).COLLECTOR_OWNER).toBe("Ada");
    expect(w.stdout).toContain("Your name: Ada");
  });

  it("keeps the name an earlier install saved when the answer is Enter", () => {
    const w = frameWorld(answers, "\n", undefined, { env: "COLLECTOR_OWNER=grace\n", name: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(`${prompt} [grace]`);
    expect(parseEnv(w.env()).COLLECTOR_OWNER).toBe("grace");
  });

  it("takes the account's first name when the script runs from a file with no input at all, as a login job runs it", () => {
    const w = frameWorld(answers, "", undefined, { account: "Ada Lovelace", name: true, noInput: true });
    expect(w.code).toBe(0);
    expect(w.out).not.toContain("no answer to");
    expect(parseEnv(w.env()).COLLECTOR_OWNER).toBe("Ada");
  });

  it("answers with no prompt from --name", () => {
    const w = frameWorld([...answers, "--name", "Ada"], "");
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain(prompt);
    expect(parseEnv(w.env()).COLLECTOR_OWNER).toBe("Ada");
  });

  it("refuses a name that is not one word, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--name", "Ada Lovelace"], "");
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("--name needs a first name");
    expect(w.cfg()).toBeNull();
  });
});
