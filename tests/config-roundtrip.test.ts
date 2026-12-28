import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const configBefore = process.env.COLLECTOR_CONFIG;
const envBefore = process.env.COLLECTOR_ENV;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-config-roundtrip-"));
const CONFIG = path.join(dir, "config.json");
const ENV = path.join(dir, ".env");
process.env.COLLECTOR_CONFIG = CONFIG;
process.env.COLLECTOR_ENV = ENV;

type Settings = typeof import("@/lib/server/settings");
type StateFile = typeof import("@/lib/server/state-file");
let settings: Settings;
let stateFile: StateFile;

const FIXTURE = {
  machines: [
    { name: "this-mac", notes: "the one on the desk" },
    { name: "work laptop", ssh: "div@vps.example.com", jobs: ["backup"], note: "renamed by hand" },
    { name: "spare", ssh: "div@spare.example.com" },
  ],
  jobs: { backup: "0 3 * * *" },
  watch: [{ machine: "work laptop", label: "backup" }],
  github: "yes",
  cards: "local",
  container: "yes",
  start_at_login: "yes",
  store: { url: "http://127.0.0.1:4100", key: "CARD_STORE_KEY", note: "written by hand" },
  hermes: "yes",
  crew: "yes",
  scheduled: "no",
  foreman_dir: "~/.hermes/foreman",
  aiProviders: ["anthropic", "mystery-provider"],
  services: [
    { name: "Example", url: "https://example.com", repo: "acme/app" },
    { name: "Hand Shop", url: "https://shop.example.com", headers: { "x-by": "hand" } },
  ],
  vendors: [
    { name: "GitHub", url: "https://www.githubstatus.com", attention: true, criticality: "critical", note: "ours" },
    { name: "Acme Custom", url: "https://status.acme.example.com" },
    { name: "Vercel", url: "https://www.vercel-status.com", attention: false },
  ],
  projects: {
    "acme/app": { stage: { name: "grow", customers: 12 }, hosting: "vercel", note: "written by hand" },
    "acme/shop": { note: "by hand" },
  },
  billing: {
    "acme/app": [{ provider: "stripe", key: "APP_STRIPE_KEY", note: "live" }],
    "kept/repo": [{ provider: "stripe", key: "OTHER_KEY" }],
  },
  youtube: { machine: "work laptop", channel: "UCabcdefghijklmnopqrstuv", note: "someday" },
  future_key: { nested: "keep me" },
  note: "a top-level key this run never offered",
};

const ENV_TEXT = [
  "CARD_STORE_KEY=a-key-of-sixteen-letters",
  "COLLECTOR_OWNER=James",
  "APP_STRIPE_KEY=rk_live_example",
].join("\n");

const reset = () => {
  fs.writeFileSync(CONFIG, `${JSON.stringify(FIXTURE, null, 2)}\n`);
  fs.writeFileSync(ENV, `${ENV_TEXT}\n`);
};

const read = () => JSON.parse(fs.readFileSync(CONFIG, "utf8"));
const keysOf = (value: Record<string, unknown>) => [...new Set([...Object.keys(FIXTURE), ...Object.keys(value)])];
const changed = (id: string, value: unknown, touched: string[]) => {
  reset();
  const before = read();
  settings.saveSetting(id, value);
  const after = read();
  const diff = keysOf(after).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
  expect(
    diff.filter((key) => !touched.includes(key)),
    `${id} changed keys it was not asked about`,
  ).toEqual([]);
  return after;
};

const ANSWERS: { id: string; value: unknown; touched: string[] }[] = [
  { id: "container", value: false, touched: ["container"] },
  { id: "start-at-login", value: false, touched: ["start_at_login"] },
  { id: "github", value: false, touched: ["github"] },
  { id: "cards", value: "local", touched: ["cards"] },
  { id: "store-url", value: "http://127.0.0.1:4101", touched: ["store"] },
  { id: "hermes", value: false, touched: ["hermes"] },
  { id: "crew", value: false, touched: ["crew"] },
  { id: "scheduled", value: true, touched: ["scheduled"] },
  { id: "foreman-dir", value: "~/.hermes/other", touched: ["foreman_dir"] },
  { id: "machines", value: ["div@spare.example.com"], touched: ["machines"] },
  { id: "ai", value: ["anthropic"], touched: ["aiProviders"] },
  { id: "youtube", value: "UCabcdefghijklmnopqrstuv", touched: ["youtube"] },
  { id: "sites", value: ["https://example.com"], touched: ["services"] },
  { id: "projects", value: ["acme/app"], touched: ["projects"] },
  { id: "vendors", value: ["github"], touched: ["vendors"] },
  {
    id: "money",
    value: [{ repo: "acme/app", provider: "stripe", key: "APP_STRIPE_KEY" }],
    touched: ["billing"],
  },
  { id: "board", value: true, touched: [] },
  { id: "github-repos", value: ["acme/new"], touched: [] },
];

beforeAll(async () => {
  reset();
  settings = await import("@/lib/server/settings");
  stateFile = await import("@/lib/server/state-file");
});

beforeEach(reset);

afterAll(() => {
  if (configBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = configBefore;
  if (envBefore === undefined) delete process.env.COLLECTOR_ENV;
  else process.env.COLLECTOR_ENV = envBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("saving config answers is a round-trip merge (collector#2141)", () => {
  it("with no answer, writes back the file unchanged, keys this run never offered included", () => {
    const before = fs.readFileSync(CONFIG, "utf8");
    settings.saveAnswers([]);
    expect(fs.readFileSync(CONFIG, "utf8")).toBe(before);
    expect(read()).toEqual(FIXTURE);
  });

  it("applying one answer changes only the keys that answer owns", () => {
    for (const answer of ANSWERS) changed(answer.id, answer.value, answer.touched);
  });

  it("keeps a renamed machine's name and a custom vendor when the offered entries change", () => {
    const machines = changed("machines", ["div@vps.example.com"], ["machines"]);
    expect(machines.machines).toEqual([
      { name: "this-mac", notes: "the one on the desk" },
      { name: "work laptop", ssh: "div@vps.example.com", jobs: ["backup"], note: "renamed by hand" },
    ]);
    const vendors = changed("vendors", ["github", "vercel"], ["vendors"]);
    expect(vendors.vendors.map((v: { name: string }) => v.name)).toEqual(["GitHub", "Acme Custom", "Vercel"]);
    expect(vendors.vendors[1]).toEqual({ name: "Acme Custom", url: "https://status.acme.example.com" });
  });

  it("unticking everything removes the offered entries, and only those", () => {
    const machines = changed("machines", [], ["machines"]);
    expect(machines.machines).toEqual([{ name: "this-mac", notes: "the one on the desk" }]);
    const sites = changed("sites", [], ["services"]);
    expect(sites.services).toBeUndefined();
    const projects = changed("projects", [], ["projects"]);
    expect(projects.projects).toBeUndefined();
    const vendors = changed("vendors", [], ["vendors"]);
    expect(vendors.vendors).toEqual([{ name: "Acme Custom", url: "https://status.acme.example.com" }]);
    const ai = changed("ai", [], ["aiProviders"]);
    expect(ai.aiProviders).toEqual(["mystery-provider"]);
    const money = changed("money", [], ["billing"]);
    expect(money.billing).toEqual({ "kept/repo": [{ provider: "stripe", key: "OTHER_KEY" }] });
  });

  it("a parse error stops the save and leaves the broken file as it was", () => {
    const broken = `{ "machines": [ { "name": "laptop" },`;
    fs.writeFileSync(CONFIG, broken);
    expect(() => settings.saveAnswers([])).toThrow(stateFile.StateFileError);
    expect(fs.readFileSync(CONFIG, "utf8")).toBe(broken);
    expect(() => settings.saveSetting("machines", [])).toThrow(/does not parse as JSON/);
    expect(fs.readFileSync(CONFIG, "utf8")).toBe(broken);
  });

  it("a config that is not an object is refused, not replaced with an empty one", () => {
    const list = `["acme/app"]`;
    fs.writeFileSync(CONFIG, list);
    expect(() => settings.saveSetting("container", true)).toThrow(/is not an object/);
    expect(fs.readFileSync(CONFIG, "utf8")).toBe(list);
  });
});
