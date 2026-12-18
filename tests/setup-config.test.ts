import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CONFIG_KEYS, unknownConfigKeys } from "@/lib/server/config";
import { warnings } from "@/lib/server/warnings";

const file = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
const sorted = (keys: readonly string[]) => [...keys].sort();

describe("unknownConfigKeys", () => {
  it("names a key Collector never reads, and passes a config of keys it does", () => {
    expect(unknownConfigKeys({ machines: [], machines_: [] })).toEqual(["machines_"]);
    expect(unknownConfigKeys(Object.fromEntries(CONFIG_KEYS.map((k) => [k, null])))).toEqual([]);
  });
  it("passes anything that is not a JSON object, and an empty config", () => {
    expect(unknownConfigKeys({})).toEqual([]);
    expect(unknownConfigKeys(null)).toEqual([]);
    expect(unknownConfigKeys("machines")).toEqual([]);
    expect(unknownConfigKeys([{ machines: [] }])).toEqual([]);
  });
});

describe("config.example.json", () => {
  it("holds only keys Collector reads, so copying it as it stands is safe", () => {
    expect(unknownConfigKeys(JSON.parse(file("config.example.json")))).toEqual([]);
  });
});

describe("README", () => {
  it("documents exactly the keys Collector reads in its Configure it table", () => {
    const table = file("README.md").split("## Configure it")[1].split("\n## ")[0];
    const documented = [...table.matchAll(/^\| `([a-z][A-Za-z_]*)`/gm)].map((m) => m[1]);
    expect(sorted(documented)).toEqual(sorted(CONFIG_KEYS));
  });
  it("points a new user at SETUP.md before hand editing", () => {
    const readme = file("README.md");
    const install = readme.split("## Install")[1].split("\n## ")[0];
    expect(install).toContain("SETUP.md");
    expect(install).toContain("config.example.json");
  });
});

describe("SETUP.md", () => {
  const setup = file("SETUP.md");
  const prompt = [...setup.matchAll(/^```text\n([\s\S]*?)^```$/gm)].map((m) => m[1]);

  it("holds one fenced prompt, pasted as it stands", () => {
    expect(prompt).toHaveLength(1);
    expect(prompt[0].trim().length).toBeGreaterThan(600);
  });
  it("names every key Collector reads and checks what it wrote", () => {
    for (const key of CONFIG_KEYS) expect(prompt[0]).toContain(key);
    expect(prompt[0]).toContain("bun run check:config");
  });
  it("writes config.json alone, and no secret into it", () => {
    expect(prompt[0]).toContain("config.json");
    expect(prompt[0]).toMatch(/only file you may (create|write)/i);
    expect(prompt[0]).toMatch(/never (put|write)[^\n]*secret/i);
    expect(setup).toContain("bun run check:config");
  });
  it("starts Collector and reports what it found and skipped", () => {
    expect(prompt[0]).toMatch(/bun start|COLLECTOR_PORT/);
    expect(prompt[0]).toMatch(/skipped/i);
  });
  it("says a running Claude Code or Codex session is found with no setup", () => {
    expect(setup).toMatch(/Claude Code/);
    expect(setup).toMatch(/Codex/);
    expect(setup).toMatch(/no setup/i);
  });
  it("reads the repo's labels for statuses, and Projects only after asking", () => {
    expect(prompt[0]).toContain("gh label list");
    expect(prompt[0]).toContain("Do you keep status on a GitHub Projects board?");
    const ask = prompt[0].indexOf("Do you keep status on a GitHub Projects board?");
    expect(prompt[0].indexOf("gh project list")).toBeGreaterThan(ask);
    expect(prompt[0].indexOf("gh project field-list")).toBeGreaterThan(ask);
    expect(prompt[0]).toMatch(/reads lanes from labels today/);
  });
  it("writes statuses with waiting, working and done, and offers the agent stack's set without overwriting", () => {
    expect(prompt[0]).toContain("statuses");
    for (const key of ["waiting", "working", "done"]) expect(prompt[0]).toContain(key);
    expect(prompt[0]).toContain("AGENT_STACK_STATUSES");
    expect(prompt[0]).toMatch(/never write those statuses over a set you detected/i);
  });
  it("names the five foundations and the dark panels in its closing report", () => {
    for (const foundation of ["Machines", "Cards", "Statuses", "Agents", "Repos dir"]) {
      expect(prompt[0]).toContain(foundation);
    }
    expect(prompt[0]).toMatch(/panels are dark and why/i);
  });
});

describe("Needs attention", () => {
  it("names a config.json key Collector does not read, so a typo is not silent", () => {
    const w = warnings({
      machines: [],
      github: {},
      cfg: { machines: [{ name: "laptop" }], machines_: [] },
      services: [],
      domains: [],
      ticketsError: null,
      x: null,
      ai: [],
    });
    expect(w).toEqual([
      { group: "cant-work", level: "warn", text: "config.json has a key Collector does not read: machines_" },
    ]);
  });
  it("says nothing about a config of keys Collector reads", () => {
    const w = warnings({
      machines: [],
      github: {},
      cfg: Object.fromEntries(CONFIG_KEYS.map((k) => [k, null])) as never,
      services: [],
      domains: [],
      ticketsError: null,
      x: null,
      ai: [],
    });
    expect(w).toEqual([]);
  });
});
