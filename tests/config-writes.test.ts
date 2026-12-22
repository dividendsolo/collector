import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const configBefore = process.env.COLLECTOR_CONFIG;
const envBefore = process.env.COLLECTOR_ENV;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-config-writes-"));
const CONFIG = path.join(dir, "config.json");
const ENV = path.join(dir, ".env");
process.env.COLLECTOR_CONFIG = CONFIG;
process.env.COLLECTOR_ENV = ENV;

type Settings = typeof import("@/lib/server/settings");
let settings: Settings;

const HAND_WRITTEN = {
  machines: [
    { name: "laptop", notes: "the one on the desk" },
    { name: "vps", ssh: "div@vps.example.com", jobs: ["backup"], hermes: "yes" },
  ],
  jobs: { backup: "0 3 * * *" },
  watch: [{ machine: "vps", label: "backup" }],
  github: "yes",
  cards: "local",
  container: "yes",
  start_at_login: "yes",
  store: { url: "http://127.0.0.1:4100", key: "CARD_STORE_KEY", note: "written by hand" },
  hermes: "yes",
  crew: "yes",
  scheduled: "no",
  foreman_dir: "~/.hermes/foreman",
  aiProviders: ["anthropic", "nous"],
  services: [
    { name: "Example", url: "https://example.com", repo: "acme/app" },
    { name: "Shop", url: "https://shop.example.com", headers: { "x-by": "hand" } },
  ],
  vendors: [
    { name: "GitHub", url: "https://www.githubstatus.com", attention: true, criticality: "critical", note: "ours" },
    { name: "Acme", url: "https://status.acme.example.com" },
    { name: "Vercel", url: "https://www.vercel-status.com", attention: false },
  ],
  projects: {
    "acme/app": { stage: { name: "grow", customers: 12 }, hosting: "vercel", note: "written by hand" },
    "acme/shop": {},
  },
  billing: {
    "acme/app": [
      { provider: "stripe", key: "APP_STRIPE_KEY", note: "live" },
      { provider: "polar", key: "APP_POLAR_TOKEN" },
    ],
  },
  youtube: { machine: "vps", channel: "UCabcdefghijklmnopqrstuv", note: "someday" },
};

const ENV_TEXT = [
  "VERCEL_TOKEN=vercel-token",
  "CARD_STORE_KEY=a-key-of-sixteen-letters",
  "APP_STRIPE_KEY=rk_live_example",
  "APP_POLAR_TOKEN=polar-example",
  "COLLECTOR_OWNER=James",
].join("\n");

const reset = () => {
  fs.writeFileSync(CONFIG, `${JSON.stringify(HAND_WRITTEN, null, 2)}\n`);
  fs.writeFileSync(ENV, `${ENV_TEXT}\n`);
};

beforeAll(async () => {
  reset();
  settings = await import("@/lib/server/settings");
});

beforeEach(reset);

afterAll(() => {
  if (configBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = configBefore;
  if (envBefore === undefined) delete process.env.COLLECTOR_ENV;
  else process.env.COLLECTOR_ENV = envBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("config.json has one writer (collector#54)", () => {
  it("leaves the file byte-identical when it saves every answer the file already holds", () => {
    const view = settings.settingsView();
    expect(view.map((answer) => answer.id).length).toBeGreaterThan(20);
    for (const answer of view) {
      reset();
      const before = fs.readFileSync(CONFIG, "utf8");
      const envText = fs.readFileSync(ENV, "utf8");
      settings.saveSetting(answer.id, answer.value);
      expect(fs.readFileSync(CONFIG, "utf8"), `${answer.id} changed config.json`).toBe(before);
      expect(fs.readFileSync(ENV, "utf8"), `${answer.id} changed .env`).toBe(envText);
    }
  });

  it("saves the install's own keys the same way on a second run", () => {
    reset();
    const answers = [
      { id: "container", value: true },
      { id: "start-at-login", value: true },
      { id: "github", value: true },
      { id: "cards", value: "local" },
      { id: "store-url", value: "http://127.0.0.1:4100" },
      { id: "hermes", value: true },
      { id: "crew", value: true },
      { id: "scheduled", value: false },
      { id: "foreman-dir", value: "~/.hermes/foreman" },
      { id: "machines", value: ["div@vps.example.com"] },
      { id: "ai", value: ["anthropic", "nous"] },
      { id: "youtube", value: "UCabcdefghijklmnopqrstuv" },
      { id: "sites", value: ["https://example.com", "https://shop.example.com"] },
      { id: "projects", value: ["acme/app", "acme/shop"] },
      { id: "vendors", value: ["github", "vercel"] },
      {
        id: "money",
        value: [
          { repo: "acme/app", provider: "stripe", key: "APP_STRIPE_KEY" },
          { repo: "acme/app", provider: "polar", key: "APP_POLAR_TOKEN" },
        ],
      },
    ];
    const before = fs.readFileSync(CONFIG, "utf8");
    settings.saveAnswers(answers);
    expect(fs.readFileSync(CONFIG, "utf8")).toBe(before);
    expect(JSON.parse(fs.readFileSync(CONFIG, "utf8"))).toEqual(HAND_WRITTEN);
  });

  it("keeps a machine, a site, a product, a status page and a payment account it was not asked about", () => {
    reset();
    settings.saveSetting("machines", []);
    expect(JSON.parse(fs.readFileSync(CONFIG, "utf8")).machines).toEqual([
      { name: "laptop", notes: "the one on the desk" },
    ]);
    reset();
    settings.saveSetting("sites", ["https://example.com"]);
    expect(JSON.parse(fs.readFileSync(CONFIG, "utf8")).services).toEqual([
      { name: "Example", url: "https://example.com", repo: "acme/app" },
    ]);
    reset();
    settings.saveSetting("projects", ["acme/app"]);
    expect(JSON.parse(fs.readFileSync(CONFIG, "utf8")).projects).toEqual({
      "acme/app": { stage: { name: "grow", customers: 12 }, hosting: "vercel", note: "written by hand" },
    });
    reset();
    settings.saveSetting("money", [{ repo: "acme/app", provider: "stripe", key: "APP_STRIPE_KEY" }]);
    expect(JSON.parse(fs.readFileSync(CONFIG, "utf8")).billing).toEqual({
      "acme/app": [{ provider: "stripe", key: "APP_STRIPE_KEY", note: "live" }],
    });
  });

  it("keeps a status page outside the catalog when the catalog ticks change", () => {
    reset();
    settings.saveSetting("vendors", ["github", "vercel"]);
    expect(JSON.parse(fs.readFileSync(CONFIG, "utf8")).vendors.map((v: { name: string }) => v.name)).toEqual([
      "GitHub",
      "Acme",
      "Vercel",
    ]);
    settings.saveSetting("vendors", ["github"]);
    const vendors = JSON.parse(fs.readFileSync(CONFIG, "utf8")).vendors;
    expect(vendors.map((v: { name: string }) => v.name)).toEqual(["GitHub", "Acme"]);
    expect(vendors[0].note).toBe("ours");
  });

  it("starts from {} only when the file is not there", () => {
    fs.rmSync(CONFIG);
    settings.saveSetting("container", true);
    expect(JSON.parse(fs.readFileSync(CONFIG, "utf8"))).toEqual({ container: "yes" });
  });
});

describe("no module but the one writes config.json", () => {
  const WRITE =
    /\b(?:writeFileSync|writeFile|appendFileSync|appendFile|saveStateText|saveStateFile|createWriteStream)\s*\(/;
  const NAMES = /CONFIG_PATH|config\.json/;
  const roots = ["lib", "app", "scripts", "components"];
  const files = (at: string): string[] =>
    fs.readdirSync(at, { withFileTypes: true }).flatMap((entry) => {
      const file = path.join(at, entry.name);
      if (entry.isDirectory()) return entry.name === "node_modules" ? [] : files(file);
      return /\.(?:ts|tsx|mts|js|mjs)$/.test(entry.name) ? [file] : [];
    });

  it("fails on a write to config.json in any other module, and names lib/server/config.ts", () => {
    const at = roots.flatMap((root) => files(path.join(ROOT, root)));
    const writes = at.filter((file) =>
      fs
        .readFileSync(file, "utf8")
        .split("\n")
        .some((line) => WRITE.test(line) && NAMES.test(line)),
    );
    const outside = writes
      .map((file) => path.relative(ROOT, file))
      .filter((file) => file !== path.join("lib", "server", "config.ts"));
    expect(outside, "these write config.json; every write goes through lib/server/config.ts").toEqual([]);
  });

  it("holds for install.sh, which no longer carries a save block of its own", () => {
    const install = fs.readFileSync(path.join(ROOT, "install.sh"), "utf8");
    expect(install).not.toContain("writeFileSync");
    expect(install).toContain("scripts/install-save.ts");
  });
});
