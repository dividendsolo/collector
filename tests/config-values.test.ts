import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { money } from "@/lib/format";
import { HOSTING_KINDS } from "@/lib/hosting";
import {
  API_CRITICALITIES,
  badConfigValues,
  claAllowlistOf,
  fixSkillsOf,
  PROJECT_STAGES,
  productOrder,
  projectEmoji,
  projectHosting,
  projectRepos,
  projectStage,
  unknownConfigKeys,
} from "@/lib/server/config";
import { renewalDays, warnings } from "@/lib/server/warnings";
import { vendorOrder } from "@/lib/vendors";

const file = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

const NAMES = PROJECT_STAGES.join(", ");

describe("a project's ladder stage (collector#363)", () => {
  const one = (stage: unknown) => ({ projects: { "acme/app": { stage } } });

  it("reads the stage object, every field of it, and nothing for a project without one", () => {
    const cfg = {
      projects: {
        "acme/app": { stage: { name: "first-100", customers: 3, as_of: "2026-11-30", cold: "2026-11-16" } },
        "acme/lib": {},
      },
    };
    expect(projectRepos(cfg)).toEqual(["acme/app", "acme/lib"]);
    expect(projectStage(cfg, "acme/app")).toEqual({
      name: "first-100",
      customers: 3,
      as_of: "2026-11-30",
      cold: "2026-11-16",
    });
    expect(projectStage(cfg, "acme/lib")).toBeUndefined();
  });

  it("reads a stage whose name is off the ladder as no stage, the way the stage ladder says", () => {
    expect(
      projectStage({ projects: { "acme/app": { stage: { name: "production", customers: 3 } } } }, "acme/app"),
    ).toBeUndefined();
  });

  it("holds the ladder's six and the two that stand apart, and refuses none of them", () => {
    expect(PROJECT_STAGES).toEqual(["idea", "manual", "build", "first-100", "grow", "sustain", "shelf", "none"]);
    for (const name of PROJECT_STAGES) expect(badConfigValues(one({ name }))).toEqual([]);
  });

  it("refuses every word of the build lifecycle it replaces", () => {
    for (const name of ["development", "testing", "production", "archived"])
      expect(badConfigValues(one({ name }))).toEqual([
        `projects["acme/app"].stage.name ${JSON.stringify(name)} is not one of ${NAMES}`,
      ]);
  });

  it("refuses a stage with no name, and a name it does not know", () => {
    expect(badConfigValues(one({ customers: 0 }))).toEqual([
      `projects["acme/app"].stage.name null is not one of ${NAMES}`,
    ]);
    expect(badConfigValues(one({ name: "selling" }))).toEqual([
      `projects["acme/app"].stage.name "selling" is not one of ${NAMES}`,
    ]);
  });

  it("refuses a customers that is not a whole number of zero or more", () => {
    const why = (v: unknown) =>
      `projects["acme/app"].stage.customers ${JSON.stringify(v)} is not a whole number of paying customers, 0 or more`;
    expect(badConfigValues(one({ name: "first-100", customers: "3" }))).toEqual([why("3")]);
    expect(badConfigValues(one({ name: "first-100", customers: 2.5 }))).toEqual([why(2.5)]);
    expect(badConfigValues(one({ name: "first-100", customers: -1 }))).toEqual([why(-1)]);
    expect(badConfigValues(one({ name: "first-100", customers: 0 }))).toEqual([]);
  });

  it("refuses an as_of or a cold that is not a real day, and takes one that is", () => {
    expect(badConfigValues(one({ name: "first-100", as_of: "2026-11-31" }))).toEqual([
      `projects["acme/app"].stage.as_of "2026-11-31" is not a date (YYYY-MM-DD)`,
    ]);
    expect(badConfigValues(one({ name: "shelf", cold: "16 Nov" }))).toEqual([
      `projects["acme/app"].stage.cold "16 Nov" is not a date (YYYY-MM-DD)`,
    ]);
    expect(badConfigValues(one({ name: "shelf", cold: "2026-02-29" }))).toEqual([
      `projects["acme/app"].stage.cold "2026-02-29" is not a date (YYYY-MM-DD)`,
    ]);
    expect(badConfigValues(one({ name: "shelf", cold: "2026-11-16" }))).toEqual([]);
  });

  it("refuses a stage that is a bare string, the shape this card replaces", () => {
    expect(badConfigValues(one("first-100"))).toEqual([
      `projects["acme/app"].stage "first-100" is not an object with a name`,
    ]);
    expect(badConfigValues(one(4))).toEqual([`projects["acme/app"].stage 4 is not an object with a name`]);
  });

  it("still reads the list the repo picker wrote before, where no repo has a stage", () => {
    const cfg = { projects: ["acme/app"] };
    expect(projectRepos(cfg)).toEqual(["acme/app"]);
    expect(projectStage(cfg, "acme/app")).toBeUndefined();
    expect(badConfigValues(cfg)).toEqual([]);
  });

  it("reads a project's hosting, and refuses a value outside the allowed ones (collector#369)", () => {
    const cfg = { projects: { "acme/app": { hosting: "local" }, "acme/lib": {} } };
    expect(projectHosting(cfg, "acme/app")).toBe("local");
    expect(projectHosting(cfg, "acme/lib")).toBeUndefined();
    expect(badConfigValues({ projects: { "acme/app": { hosting: "shipping" } } })).toEqual([
      `projects["acme/app"].hosting "shipping" is not one of ${HOSTING_KINDS.join(", ")}`,
    ]);
    expect(badConfigValues({ projects: { "acme/app": { hosting: "vercel" } } })).toEqual([]);
  });
});

describe("a vendor's criticality (collector#78)", () => {
  const vendor = (name: string, criticality?: string, incident = false) => ({
    name,
    url: `https://${name.toLowerCase()}.example`,
    state: incident ? "major" : "ok",
    incidents: incident ? [{ name: "API errors", impact: "major", url: "" }] : [],
    criticality,
  });
  const names = (rows: ReturnType<typeof vendor>[]) => vendorOrder(rows).map((v) => v.name);

  it("sorts a vendor we depend on heavily that shows an incident to the top", () => {
    expect(names([vendor("Railway", "low"), vendor("Cloudflare", "critical", true), vendor("GitHub")])).toEqual([
      "Cloudflare",
      "GitHub",
      "Railway",
    ]);
  });

  it("leaves a heavy vendor with no incident, and a light one with an incident, where they were", () => {
    expect(
      names([vendor("Vercel", "critical"), vendor("Stripe", "high", true), vendor("Railway", "low", true)]),
    ).toEqual(["Stripe", "Railway", "Vercel"]);
  });

  it("keeps a heavy vendor whose only incident is stale below a live outage", () => {
    const github = { ...vendor("GitHub", "critical"), incidents: [{ name: "Old notice", impact: "none", url: "" }] };
    expect(names([github, vendor("Stripe", "medium", true)])).toEqual(["Stripe", "GitHub"]);
  });

  it("refuses a criticality outside the allowed values", () => {
    expect(badConfigValues({ vendors: [{ name: "GitHub", url: "u", criticality: "urgent" }] })).toEqual([
      `vendors[0] (GitHub).criticality "urgent" is not one of ${API_CRITICALITIES.join(", ")}`,
    ]);
    expect(badConfigValues({ vendors: [{ name: "GitHub", url: "u", criticality: "high" }] })).toEqual([]);
    expect(badConfigValues({ vendors: [{ name: "GitHub", url: "u" }] })).toEqual([]);
  });
});

const inDays = (days: number) => {
  const d = new Date(Date.now() + days * 864e5);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

describe("a subscription's renewal date (collector#78)", () => {
  const rows = (sub: Record<string, unknown>) =>
    warnings({
      machines: [],
      github: {},
      cfg: { subscriptions: [{ name: "Hosting", amount: 20, ...sub }] } as never,
      services: [],
      domains: [],
      ticketsError: null,
      x: null,
      ai: [],
    });

  it("warns for a renewal inside the week, and says nothing for one outside it", () => {
    expect(rows({ renews: inDays(3) })).toEqual([
      { group: "money", level: "warn", text: `Hosting renews on ${inDays(3)} for ${money(20)}` },
    ]);
    expect(rows({ renews: inDays(30) })).toEqual([]);
    expect(rows({})).toEqual([]);
  });

  it("counts whole calendar days, so an evening is not another day", () => {
    expect(renewalDays("2026-11-15", Date.parse("2026-11-12T23:50:00"))).toBe(3);
    expect(renewalDays("2026-11-15", Date.parse("2026-11-15T00:10:00"))).toBe(0);
  });

  it("refuses a renewal date that is not a date", () => {
    expect(
      badConfigValues({ subscriptions: [{ name: "Hosting", amount: 20, renews: "next tuesday" }] as never }),
    ).toEqual([`subscriptions[0] (Hosting).renews "next tuesday" is not a date (YYYY-MM-DD)`]);
    expect(
      badConfigValues({ subscriptions: [{ name: "Hosting", amount: 20, renews: "2026-11-15" }] as never }),
    ).toEqual([]);
  });
});

describe("the product order the queue reads from the config (collector#615)", () => {
  const order = (products: unknown) => badConfigValues({ board: { lanes: {}, priorities: {}, products } });

  it("takes a list of repo names, whole or short", () => {
    expect(order(["acme/alpha", "bravo"])).toEqual([]);
    expect(order([])).toEqual([]);
    expect(order(undefined)).toEqual([]);
  });

  it("refuses a value that is not a list of names", () => {
    expect(order("alpha")).toEqual(['board.products "alpha" is not a list of repo names']);
    expect(order(["alpha", 7])).toEqual(['board.products ["alpha",7] is not a list of repo names']);
  });

  it("leaves out an empty name, so a blank line in the config ranks nothing", () => {
    expect(productOrder({ board: { lanes: {}, priorities: {}, products: ["alpha", "", " "] } } as never)).toEqual([
      "alpha",
    ]);
    expect(productOrder({} as never)).toEqual([]);
  });
});

describe("a project's own emoji for its mark (collector#615)", () => {
  it("reads one emoji off the project's entry, by its short name or the whole one", () => {
    const cfg = { projects: { "acme/widgets": { emoji: "🔥" } } } as never;
    expect(projectEmoji(cfg, "widgets")).toBe("🔥");
    expect(projectEmoji(cfg, "acme/widgets")).toBe("🔥");
    expect(projectEmoji(cfg, "other")).toBeUndefined();
    expect(projectEmoji({ projects: ["acme/widgets"] } as never, "widgets")).toBeUndefined();
  });

  it("refuses an empty emoji", () => {
    expect(badConfigValues({ projects: { "acme/widgets": { emoji: "🔥" } } })).toEqual([]);
    expect(badConfigValues({ projects: { "acme/widgets": { emoji: "" } } })).toEqual([
      'projects["acme/widgets"].emoji "" is not one emoji',
    ]);
    expect(badConfigValues({ projects: { "acme/widgets": { emoji: 7 } } })).toEqual([
      'projects["acme/widgets"].emoji 7 is not one emoji',
    ]);
  });
});

describe("the files a new user reads (collector#78)", () => {
  it("names the three fields in config.example.json and README.md", () => {
    for (const p of ["config.example.json", "README.md"]) {
      for (const field of ["stage", "criticality", "renews"]) expect(file(p)).toContain(field);
    }
  });

  it("config.example.json sets each field to a value Collector knows", () => {
    const cfg = JSON.parse(file("config.example.json"));
    const stages: unknown[] = Object.values(cfg.projects || {}).map((p: any) => p?.stage);
    expect(stages.filter(Boolean).length).toBeGreaterThan(0);
    for (const s of stages.filter(Boolean))
      expect(badConfigValues({ projects: { "owner/a-project": { stage: s } } })).toEqual([]);
    expect(stages.some((s: any) => s?.cold)).toBe(true);
    expect((cfg.vendors || []).filter((v: any) => v.criticality).length).toBeGreaterThan(0);
    for (const v of cfg.vendors || []) if (v.criticality) expect(API_CRITICALITIES).toContain(v.criticality);
    expect((cfg.subscriptions || []).filter((s: any) => s.renews).length).toBeGreaterThan(0);
    for (const s of cfg.subscriptions || []) if (s.renews) expect(s.renews).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("config.example.json teaches no word of the build lifecycle Collector no longer takes", () => {
    const example = file("config.example.json");
    for (const dead of ["development", "testing", "archived"]) expect(example).not.toContain(`"${dead}"`);
    expect(JSON.stringify(JSON.parse(example).projects)).not.toMatch(/"stage":\s*"/);
  });
});

describe("the card store's address and key (collector#422)", () => {
  const good = { url: "http://127.0.0.1:4100", key: "CARD_STORE_KEY" };

  it("takes an address and the name of a key in .env", () => {
    expect(badConfigValues({ store: good })).toEqual([]);
    expect(unknownConfigKeys({ store: good })).toEqual([]);
  });

  it("names a url that is not an address, a key that is not a name, and a value that is not an object", () => {
    expect(badConfigValues({ store: { url: "127.0.0.1:4100", key: "CARD_STORE_KEY" } })).toEqual([
      'store.url "127.0.0.1:4100" is not an http or https address',
    ]);
    expect(badConfigValues({ store: { url: "https://cards.example.com", key: "" } })).toEqual([
      'store.key "" is not the name of a key in .env',
    ]);
    expect(badConfigValues({ store: 5 })).toEqual(["store 5 is not an object with url and key"]);
  });
});

describe("the tailnet devices allowed to reach Collector (collector#233)", () => {
  it("takes a list of tailnet addresses, and an empty list", () => {
    expect(badConfigValues({ serve_devices: ["100.64.0.7", "fd7a:115c:a1e0::1"] })).toEqual([]);
    expect(badConfigValues({ serve_devices: [] })).toEqual([]);
    expect(unknownConfigKeys({ serve_devices: [] })).toEqual([]);
  });

  it("names an entry that is not a tailnet address, and a value that is not a list", () => {
    expect(badConfigValues({ serve_devices: "100.64.0.7" })).toEqual([
      'serve_devices "100.64.0.7" is not a list of tailnet addresses',
    ]);
    expect(badConfigValues({ serve_devices: ["100.64.0.7", "workmac"] })).toEqual([
      'serve_devices[1] "workmac" is not a tailnet address',
    ]);
    expect(badConfigValues({ serve_devices: ["192.0.2.5", "fd7a:115b::1", 7] })).toEqual([
      'serve_devices[0] "192.0.2.5" is not a tailnet address',
      'serve_devices[1] "fd7a:115b::1" is not a tailnet address',
      "serve_devices[2] 7 is not a tailnet address",
    ]);
  });
});

describe("the YouTube channel's machine and id (collector#576)", () => {
  const good = { machine: "vps", channel: "UCxxxxxxxxxxxxxxxxxxxxxx" };

  it("takes a machine name and a channel id", () => {
    expect(badConfigValues({ youtube: good })).toEqual([]);
    expect(unknownConfigKeys({ youtube: good })).toEqual([]);
  });

  it("names a machine or a channel that is not a string, and a value that is not an object", () => {
    expect(badConfigValues({ youtube: { channel: "UC1" } })).toEqual([
      "youtube.machine null is not the name of a machine in machines",
    ]);
    expect(badConfigValues({ youtube: { machine: "vps", channel: "" } })).toEqual([
      'youtube.channel "" is not a channel ID',
    ]);
    expect(badConfigValues({ youtube: 5 })).toEqual(["youtube 5 is not an object with machine and channel"]);
  });
});

describe("the rules a proposal is marked against (collector#632)", () => {
  it("takes a minimum in dollars and the kinds of work he takes, spelled either way", () => {
    const good = { minimum_budget: 2_000, takes: ["website", "web app"] };
    expect(badConfigValues({ proposal_checks: good })).toEqual([]);
    expect(unknownConfigKeys({ proposal_checks: good })).toEqual([]);
    expect(badConfigValues({ proposal_checks: {} })).toEqual([]);
  });

  it("names a minimum that is not a number of dollars, 0 or more", () => {
    for (const minimum_budget of ["2000", -1])
      expect(badConfigValues({ proposal_checks: { minimum_budget } })).toEqual([
        `proposal_checks.minimum_budget ${JSON.stringify(minimum_budget)} is not an amount of dollars, 0 or more`,
      ]);
  });

  it("names a kind of work a proposal cannot be, and a takes that is not a list", () => {
    expect(badConfigValues({ proposal_checks: { takes: ["website", "blog"] } })).toEqual([
      'proposal_checks.takes[1] "blog" is not one of the kinds of work a proposal can be: website, web-app, agent-crew, other',
    ]);
    expect(badConfigValues({ proposal_checks: { takes: "website" } })).toEqual([
      'proposal_checks.takes "website" is not a list of kinds of work',
    ]);
    expect(badConfigValues({ proposal_checks: 5 })).toEqual([
      "proposal_checks 5 is not an object with minimum_budget and takes",
    ]);
  });
});

describe("the repo rename, x search skill and agent stack folder read from config (collector#665)", () => {
  const good = {
    repo_rename: { from: "example/old-repo", to: "example/new-repo" },
    x_skill: "search-x",
    agent_stack_dir: "~/.local/share/example/current",
  };

  it("takes a repo rename, a skill name and a folder, and reads every key", () => {
    expect(badConfigValues(good)).toEqual([]);
    expect(unknownConfigKeys(good)).toEqual([]);
  });

  it("names a repo rename that is not two owner/name repos", () => {
    expect(badConfigValues({ repo_rename: "example/old-repo" })).toEqual([
      'repo_rename "example/old-repo" is not an object with from and to',
    ]);
    expect(badConfigValues({ repo_rename: { from: "old-repo", to: "example/new-repo" } })).toEqual([
      'repo_rename.from "old-repo" is not owner/name',
    ]);
    expect(badConfigValues({ repo_rename: { from: "example/old-repo", to: "" } })).toEqual([
      'repo_rename.to "" is not owner/name',
    ]);
  });

  it("names a skill or folder that is empty or not a string", () => {
    expect(badConfigValues({ x_skill: "" })).toEqual(['x_skill "" is not a skill name']);
    expect(badConfigValues({ x_skill: 7 })).toEqual(["x_skill 7 is not a skill name"]);
    expect(badConfigValues({ agent_stack_dir: "" })).toEqual(['agent_stack_dir "" is not a folder']);
    expect(badConfigValues({ agent_stack_dir: 7 })).toEqual(["agent_stack_dir 7 is not a folder"]);
  });

  it("takes a foreman folder and names one that is empty or not a string", () => {
    expect(badConfigValues({ foreman_dir: "~/.hermes/foreman" })).toEqual([]);
    expect(unknownConfigKeys({ foreman_dir: "~/.hermes/foreman" })).toEqual([]);
    expect(badConfigValues({ foreman_dir: "" })).toEqual(['foreman_dir "" is not a folder']);
    expect(badConfigValues({ foreman_dir: 7 })).toEqual(["foreman_dir 7 is not a folder"]);
  });
});

describe("the service prices and Briefs the page reads from config (collector#639)", () => {
  const good = {
    tier_prices: { Website: 2_500 },
    briefs: [{ name: "Weekly report", skill: "weekly-review" }, { name: "Inbox digest" }],
  };

  it("takes a price per service and a list of Briefs, and reads every key", () => {
    expect(badConfigValues(good)).toEqual([]);
    expect(unknownConfigKeys(good)).toEqual([]);
    expect(badConfigValues({ tier_prices: {}, briefs: [] })).toEqual([]);
  });

  it("names a price that is not dollars, a Brief entry that is not an object, and a skill that is not a name", () => {
    expect(badConfigValues({ tier_prices: { Website: "2500" } })).toEqual([
      'tier_prices["Website"] "2500" is not an amount of dollars, 0 or more',
    ]);
    expect(badConfigValues({ tier_prices: 5 })).toEqual(["tier_prices 5 is not an object of tier name to dollars"]);
    expect(badConfigValues({ briefs: "Weekly report" })).toEqual([
      'briefs "Weekly report" is not a list of Briefs with a name and an optional skill',
    ]);
    expect(badConfigValues({ briefs: [null] })).toEqual([
      "briefs[0] null is not an object with a name and an optional skill",
    ]);
    expect(badConfigValues({ briefs: [{ skill: "weekly-review" }] })).toEqual([
      "briefs[0].name null is not a Brief name",
    ]);
    expect(badConfigValues({ briefs: [{ name: "Weekly report", skill: "" }] })).toEqual([
      'briefs[0] (Weekly report).skill "" is not a skill name',
    ]);
    expect(badConfigValues({ briefs: [{ name: "Weekly report", filter: "no" }] })).toEqual([
      'briefs[0] (Weekly report).filter "no" is not true or false',
    ]);
  });
});

describe("the CLA allowlist and fix skills read from config (collector#668)", () => {
  const good = {
    cla_allowlist: ["example-owner", "another-owner"],
    fix_skills: { triage: "triage", waiting: "waiting", diagnosing: "diagnosing-bugs" },
  };

  it("takes a CLA allowlist and the fix skills, and reads every key", () => {
    expect(badConfigValues(good)).toEqual([]);
    expect(unknownConfigKeys(good)).toEqual([]);
    expect(badConfigValues({ cla_allowlist: [] })).toEqual([]);
    expect(badConfigValues({ fix_skills: {} })).toEqual([]);
  });

  it("names a CLA allowlist entry that is not a GitHub login", () => {
    expect(badConfigValues({ cla_allowlist: "example-owner" })).toEqual([
      'cla_allowlist "example-owner" is not a list of GitHub logins',
    ]);
    expect(badConfigValues({ cla_allowlist: ["example-owner", "not a login"] })).toEqual([
      'cla_allowlist[1] "not a login" is not a GitHub login',
    ]);
  });

  it("names a fix skill that is not an object or a skill name", () => {
    expect(badConfigValues({ fix_skills: "triage" })).toEqual([
      'fix_skills "triage" is not an object with triage, waiting and diagnosing skills',
    ]);
    expect(badConfigValues({ fix_skills: { triage: "" } })).toEqual(['fix_skills.triage "" is not a skill name']);
    expect(badConfigValues({ fix_skills: { diagnosing: 7 } })).toEqual(["fix_skills.diagnosing 7 is not a skill name"]);
  });

  it("reads the keys, and none of the values when a key is left out", () => {
    expect(claAllowlistOf(good, {})).toEqual(["example-owner", "another-owner"]);
    expect(claAllowlistOf({}, {})).toEqual([]);
    expect(fixSkillsOf(good)).toEqual(good.fix_skills);
    expect(fixSkillsOf({})).toEqual({ triage: undefined, waiting: undefined, diagnosing: undefined });
  });
});
