import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { badConfigValues, CONFIG_KEYS, unknownConfigKeys } from "@/lib/server/config";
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
  it("names config.example.json in the install section for editing by hand", () => {
    const readme = file("README.md");
    const install = readme.split("## Install")[1].split("\n## ")[0];
    expect(install).toContain("config.example.json");
  });
});

describe("start_at_login", () => {
  it("takes yes or no, and refuses anything else", () => {
    expect(badConfigValues({ start_at_login: "yes" })).toEqual([]);
    expect(badConfigValues({ start_at_login: "no" })).toEqual([]);
    expect(badConfigValues({ start_at_login: true })).toEqual(["start_at_login true is not yes or no"]);
    expect(badConfigValues({ start_at_login: "maybe" })).toEqual(['start_at_login "maybe" is not yes or no']);
  });
});

describe("container", () => {
  it("takes yes or no, and refuses anything else", () => {
    expect(badConfigValues({ container: "yes" })).toEqual([]);
    expect(badConfigValues({ container: "no" })).toEqual([]);
    expect(badConfigValues({ container: true })).toEqual(["container true is not yes or no"]);
    expect(badConfigValues({ container: "maybe" })).toEqual(['container "maybe" is not yes or no']);
  });
});

describe("github", () => {
  it("takes yes or no, and refuses anything else", () => {
    expect(badConfigValues({ github: "yes" })).toEqual([]);
    expect(badConfigValues({ github: "no" })).toEqual([]);
    expect(badConfigValues({ github: true })).toEqual(["github true is not yes or no"]);
    expect(badConfigValues({ github: "maybe" })).toEqual(['github "maybe" is not yes or no']);
  });
});

describe("hermes", () => {
  it("takes yes or no, and refuses anything else", () => {
    expect(badConfigValues({ hermes: "yes" })).toEqual([]);
    expect(badConfigValues({ hermes: "no" })).toEqual([]);
    expect(badConfigValues({ hermes: true })).toEqual(["hermes true is not yes or no"]);
    expect(badConfigValues({ hermes: "maybe" })).toEqual(['hermes "maybe" is not yes or no']);
  });
});

describe("crew", () => {
  it("takes yes or no, and refuses anything else", () => {
    expect(badConfigValues({ crew: "yes" })).toEqual([]);
    expect(badConfigValues({ crew: "no" })).toEqual([]);
    expect(badConfigValues({ crew: true })).toEqual(["crew true is not yes or no"]);
    expect(badConfigValues({ crew: "maybe" })).toEqual(['crew "maybe" is not yes or no']);
  });
});

describe("scheduled", () => {
  it("takes yes or no, and refuses anything else", () => {
    expect(badConfigValues({ scheduled: "yes" })).toEqual([]);
    expect(badConfigValues({ scheduled: "no" })).toEqual([]);
    expect(badConfigValues({ scheduled: true })).toEqual(["scheduled true is not yes or no"]);
    expect(badConfigValues({ scheduled: "maybe" })).toEqual(['scheduled "maybe" is not yes or no']);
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
