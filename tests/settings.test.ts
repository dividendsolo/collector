import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SettingAnswer } from "@/lib/settings";

const ROOT = process.cwd();
const PYTHON = spawnSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim();
const BUN = fs.realpathSync(spawnSync("which", ["bun"], { encoding: "utf8" }).stdout.trim());

const configBefore = process.env.COLLECTOR_CONFIG;
const envBefore = process.env.COLLECTOR_ENV;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-settings-"));
const CONFIG = path.join(dir, "config.json");
const ENV = path.join(dir, ".env");
process.env.COLLECTOR_CONFIG = CONFIG;
process.env.COLLECTOR_ENV = ENV;

type Settings = typeof import("@/lib/server/settings");
let settings: Settings;
let route: typeof import("@/app/api/settings/route");

const HOST = "127.0.0.1:4000";
const readText = (file: string) => fs.readFileSync(file, "utf8");
const write = (file: string, text: string) => fs.writeFileSync(file, text);
const readConfig = (file = CONFIG) => JSON.parse(readText(file));
const readEnv = (file = ENV) => readText(file);

const base = {
  machines: [{ name: "laptop" }, { name: "vps", ssh: "vps-host" }],
  container: "no",
  start_at_login: "yes",
  github: "yes",
  cards: "local",
  store: { url: "http://127.0.0.1:4100", key: "CARD_STORE_KEY" },
  hermes: "no",
  crew: "yes",
  scheduled: "no",
  aiProviders: ["anthropic", "nous"],
  services: [{ name: "example.com", url: "https://example.com" }],
  projects: { "acme/app": {} },
  vendors: [{ name: "GitHub", url: "https://www.githubstatus.com", attention: true }],
  billing: { "acme/app": [{ provider: "stripe", key: "APP_STORE_KEY" }] },
  youtube: { channel: "UCabcdefghijklmnopqrstuv" },
};

const reset = () => {
  write(CONFIG, `${JSON.stringify(base, null, 2)}\n`);
  write(
    ENV,
    [
      "COLLECTOR_OWNER=James",
      "VERCEL_TOKEN=vercel-token",
      "CARD_STORE_KEY=a-key-of-sixteen-letters",
      "APP_STORE_KEY=rk_live_example",
    ].join("\n") + "\n",
  );
};

const change = (id: string, value: unknown) =>
  route.POST(
    new Request(`http://${HOST}/api/settings`, {
      method: "POST",
      headers: { host: HOST, "content-type": "application/json" },
      body: JSON.stringify({ id, value }),
    }),
  );

const cli = (args: string[], input = "", config = CONFIG, env = ENV) =>
  spawnSync(BUN, [path.join(ROOT, "scripts", "settings.ts"), ...args], {
    cwd: ROOT,
    encoding: "utf8",
    input,
    env: { ...process.env, COLLECTOR_CONFIG: config, COLLECTOR_ENV: env },
  });

const answerFor = (list: SettingAnswer[], id: string) => list.find((a) => a.id === id);

beforeAll(async () => {
  reset();
  settings = await import("@/lib/server/settings");
  route = await import("@/app/api/settings/route");
});

afterAll(() => {
  if (configBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = configBefore;
  if (envBefore === undefined) delete process.env.COLLECTOR_ENV;
  else process.env.COLLECTOR_ENV = envBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("the install's answers on the Settings page (collector#23)", () => {
  it("lists every answer the install asks, in the install's order, each with what it shows on the page", () => {
    reset();
    const view = settings.settingsView();
    expect(view.map((a) => a.id)).toEqual([
      "container",
      "start-at-login",
      "github",
      "cards",
      "store-url",
      "store-key",
      "hermes",
      "crew",
      "scheduled",
      "machines",
      "ai",
      "service-x",
      "service-vercel",
      "service-cloudflare",
      "service-jog",
      "service-analytics",
      "youtube",
      "sites",
      "projects",
      "vendors",
      "money",
      "name",
      "agent",
      "agent-where",
    ]);
    for (const answer of view) {
      expect(answer.question).toBeTruthy();
      expect(answer.shows).toBeTruthy();
    }
    expect(answerFor(view, "hermes")?.question).toBe("Monitor the Hermes cron jobs and profiles found here?");
    expect(answerFor(view, "hermes")?.shows).toContain("Cron Jobs");
  });

  it("reads the current answer from config.json and .env, so a tick shows the state the install left", () => {
    const view = settings.settingsView();
    expect(answerFor(view, "container")?.value).toBe(false);
    expect(answerFor(view, "start-at-login")?.value).toBe(true);
    expect(answerFor(view, "hermes")?.value).toBe(false);
    expect(answerFor(view, "scheduled")?.value).toBe(false);
    expect(answerFor(view, "cards")?.value).toBe("local");
    expect(answerFor(view, "machines")?.value).toEqual(["vps-host"]);
    expect(answerFor(view, "ai")?.value).toEqual(["anthropic", "nous"]);
    expect(answerFor(view, "service-vercel")?.value).toBe(true);
    expect(answerFor(view, "service-cloudflare")?.value).toBe(false);
    expect(answerFor(view, "sites")?.value).toEqual(["https://example.com"]);
    expect(answerFor(view, "projects")?.value).toEqual(["acme/app"]);
    expect(answerFor(view, "vendors")?.value).toEqual(["github"]);
    expect(answerFor(view, "youtube")?.value).toBe("UCabcdefghijklmnopqrstuv");
    expect(answerFor(view, "name")?.value).toBe("James");
    expect(answerFor(view, "vendors")?.choices?.map((c) => c.value)).toContain("cloudflare");
    expect(answerFor(view, "ai")?.choices?.map((c) => c.value)).toEqual([
      "anthropic",
      "nous",
      "kimi-coding",
      "minimax",
      "xai-oauth",
    ]);
    expect(answerFor(view, "money")?.value).toEqual([{ repo: "acme/app", provider: "stripe", key: "APP_STORE_KEY" }]);
  });

  it("saves one answer from the page and keeps every other key", async () => {
    reset();
    const answer = await change("hermes", true);
    expect(answer.status).toBe(200);
    expect(readConfig().hermes).toBe("yes");
    expect(readConfig().start_at_login).toBe("yes");
    expect(readConfig().projects).toEqual({ "acme/app": {} });
    await change("hermes", false);
    expect(readConfig().hermes).toBe("no");
  });

  it("turning Hermes off on the page removes its jobs and its profiles from the dashboard", async () => {
    reset();
    const home = path.join(dir, "home");
    fs.mkdirSync(path.join(home, ".hermes", "cron"), { recursive: true });
    write(
      path.join(home, ".hermes", "cron", "jobs.json"),
      JSON.stringify({ jobs: [{ id: "job-1", name: "Nightly backup", enabled: true, state: "scheduled" }] }),
    );
    const bin = path.join(dir, "bin");
    fs.mkdirSync(bin, { recursive: true });
    fs.symlinkSync(PYTHON, path.join(bin, "python3"));
    const dashboard = () => {
      const run = spawnSync(PYTHON, [path.join(ROOT, "collect.py"), readText(CONFIG)], {
        cwd: ROOT,
        encoding: "utf8",
        env: { PATH: bin, HOME: home, NODE_ENV: "test" },
      });
      expect(run.stderr).toBe("");
      return JSON.parse(run.stdout);
    };
    await change("hermes", true);
    expect(dashboard().jobs.map((j: { name: string }) => j.name)).toEqual(["Nightly backup"]);
    await change("hermes", false);
    const off = dashboard();
    expect(off.jobs).toEqual([]);
    expect(off.profiles).toEqual([]);
  });

  it("saves a list, a pick and a typed field, and keeps the .env answers in .env", async () => {
    reset();
    expect((await change("vendors", ["github", "vercel"])).status).toBe(200);
    expect(readConfig().vendors.map((v: { name: string }) => v.name)).toEqual(["GitHub", "Vercel"]);
    await change("vendors", []);
    expect(readConfig().vendors).toBeUndefined();
    await change("sites", ["https://example.com", "https://shop.example.com"]);
    expect(readConfig().services.map((s: { url: string }) => s.url)).toEqual([
      "https://example.com",
      "https://shop.example.com",
    ]);
    await change("name", "Sam");
    expect(readEnv()).toContain("COLLECTOR_OWNER=Sam");
    await change("service-vercel", false);
    expect(readEnv()).not.toContain("VERCEL_TOKEN=");
    await change("service-vercel", "a-new-vercel-token");
    expect(readEnv()).toContain("VERCEL_TOKEN=a-new-vercel-token");
    await change("cards", "server");
    expect(readConfig().cards).toBe("server");
  });

  it("refuses an answer it cannot write, and leaves the file alone", async () => {
    reset();
    const before = readText(CONFIG);
    for (const [id, value] of [
      ["no-such-answer", true],
      ["hermes", "maybe"],
      ["cards", "cloud"],
      ["vendors", ["not-a-page"]],
      ["name", "James Bond"],
      ["service-vercel", "has a space"],
      ["store-url", "example.com"],
      ["store-url", ""],
      ["money", [{ repo: "acme/app", provider: "paypal" }]],
      ["ai", ["no-such-provider"]],
      ["projects", ["not-a-repo"]],
    ] as [string, unknown][]) {
      expect((await change(id, value)).status).toBe(400);
    }
    expect(readText(CONFIG)).toBe(before);
    await change("github", false);
    expect((await change("cards", "github")).status).toBe(400);
    expect(readConfig().cards).toBe("local");
  });

  it("keeps each saved machine's name and keys when the machines answer changes", async () => {
    reset();
    write(
      CONFIG,
      JSON.stringify({
        ...base,
        machines: [
          { name: "laptop", hermes: "yes" },
          { name: "vps", ssh: "div@vps.example.com", jobs: ["backup"] },
        ],
        youtube: { machine: "vps", channel: "UCabcdefghijklmnopqrstuv" },
      }),
    );
    expect((await change("machines", ["div@vps.example.com", "box.example.com"])).status).toBe(200);
    expect(readConfig().machines).toEqual([
      { name: "laptop", hermes: "yes" },
      { name: "vps", ssh: "div@vps.example.com", jobs: ["backup"] },
      { name: "box.example.com", ssh: "box.example.com" },
    ]);
    expect(readConfig().youtube.machine).toBe("vps");
  });

  it("keeps a status page that is not in the catalog when the catalog ticks change", async () => {
    reset();
    const acme = { name: "Acme", url: "https://status.acme.example.com" };
    write(CONFIG, JSON.stringify({ ...base, vendors: [...base.vendors, acme] }));
    expect((await change("vendors", ["github", "vercel"])).status).toBe(200);
    expect(readConfig().vendors.map((v: { name: string }) => v.name)).toEqual(["GitHub", "Acme", "Vercel"]);
  });

  it("shows only the AI providers it can read, and keeps the others in config on a save", async () => {
    reset();
    write(CONFIG, JSON.stringify({ ...base, aiProviders: ["anthropic", "openai"] }));
    expect(answerFor(settings.settingsView(), "ai")?.value).toEqual(["anthropic"]);
    expect((await change("ai", ["anthropic", "nous"])).status).toBe(200);
    expect(readConfig().aiProviders).toEqual(["anthropic", "openai", "nous"]);
    expect((await change("ai", [])).status).toBe(200);
    expect(readConfig().aiProviders).toEqual(["openai"]);
  });

  it("reports a refused value from the command as kept, and exits non-zero", () => {
    reset();
    const before = readText(ENV);
    const run = cli(["--set", "name=123"]);
    expect(run.status).not.toBe(0);
    expect(run.stdout).toContain("kept name");
    expect(run.stdout).not.toContain("saved");
    expect(run.stderr).toContain("a first name is one word of letters");
    expect(readText(ENV)).toBe(before);
  });

  it("writes the same settings from the terminal command as from the page", async () => {
    reset();
    const other = `${dir}-cli`;
    fs.mkdirSync(other, { recursive: true });
    const cliConfig = path.join(other, "config.json");
    const cliEnv = path.join(other, ".env");
    write(cliConfig, readText(CONFIG));
    write(cliEnv, readText(ENV));
    expect((await change("vendors", ["github", "minimax"])).status).toBe(200);
    const run = cli(["--set", "vendors=github,minimax"], "", cliConfig, cliEnv);
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    expect(readConfig(cliConfig)).toEqual(readConfig());
    expect((await change("name", "Sam")).status).toBe(200);
    const name = cli(["--set", "name=Sam"], "", cliConfig, cliEnv);
    expect(name.status).toBe(0);
    expect(readEnv(cliEnv)).toEqual(readEnv());
  });

  it("asks the same questions with the current answer as the default, and Enter keeps it", () => {
    reset();
    const before = readText(CONFIG);
    const run = cli([], "\n".repeat(40));
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("Monitor the Hermes cron jobs and profiles found here? [y/N]");
    expect(run.stdout).toContain("Start Collector when you log in? [Y/n]");
    expect(run.stdout).toContain("Show usage from your AI providers?");
    expect(readText(CONFIG)).toBe(before);
  });

  it("shows every answer from the command when asked, with no prompt", () => {
    reset();
    const run = cli(["--show"]);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("hermes");
    expect(run.stdout).toContain("off");
    expect(run.stdout).toContain("name");
    expect(run.stdout).toContain("James");
  });
});
