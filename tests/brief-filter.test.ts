import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  ALL_FILTER,
  type Brief,
  briefFilters,
  filterCounts,
  filterInbox,
  keepFilter,
  savedFilter,
  walkSkill,
} from "@/lib/briefs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-brief-filter-"));
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = path.join(dir, "config.json");
let tick = Math.floor(Date.now() / 1000);
const writeConfig = (cfg: unknown) => {
  const file = process.env.COLLECTOR_CONFIG as string;
  fs.writeFileSync(file, JSON.stringify(cfg));
  tick += 2;
  fs.utimesSync(file, tick, tick);
};
writeConfig({});

afterAll(() => {
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

const OUR_BRIEFS = [
  { name: "Lead Watch" },
  { name: "What Changed" },
  { name: "Emil Watch", skill: "emil-watch" },
  { name: "Lockyer Watch", skill: "lockyer-watch" },
  { name: "Illyism Watch", skill: "illyism-watch" },
];

const NAMED = [{ name: "Weekly Report" }, { name: "Lead Digest" }];
const FILTERS = briefFilters(NAMED);

const b = (brief: string, file: string): Brief => ({
  machine: "buildbox",
  file,
  brief,
  subject: brief,
  sent_at: null,
  read: false,
  archived: false,
});

const inbox = [
  b("Lead Digest", "2026-11-23-lead.md"),
  b("Weekly Report", "2026-11-24-report.md"),
  b("Build Report", "2026-11-25-build.md"),
  b("Lead Digest", "2026-11-29-lead.md"),
  b("Build Report", "2026-12-01-build.md"),
];

describe("the Briefs filter comes from config.json", () => {
  it("offers All and each Brief the config names, in the order it names them", () => {
    expect(FILTERS.map((f) => f.label)).toEqual(["All", "Weekly Report", "Lead Digest"]);
    expect(FILTERS[0].key).toBe(ALL_FILTER);
  });

  it("reads our five Briefs from a temp config and gives the same filters as today", async () => {
    writeConfig({ briefs: OUR_BRIEFS });
    const { config } = await import("@/lib/server/config");
    expect(briefFilters(config().briefs)).toEqual([
      { key: ALL_FILTER, label: "All" },
      ...OUR_BRIEFS.map((entry) => ({ key: entry.name, label: entry.name })),
    ]);
  });

  it("offers All alone when the config has no briefs key, and drops what is not a named entry", async () => {
    writeConfig({});
    const { config } = await import("@/lib/server/config");
    expect(config().briefs).toBeUndefined();
    const all = [{ key: ALL_FILTER, label: "All" }];
    expect(briefFilters(config().briefs)).toEqual(all);
    expect(walkSkill("Lead Watch", config().briefs)).toBeNull();
    expect(briefFilters(undefined)).toEqual(all);
    expect(briefFilters(null)).toEqual(all);
    expect(briefFilters([])).toEqual(all);
    expect(briefFilters("Weekly Report")).toEqual(all);
    expect(briefFilters([null, "", 3, {}, { name: "" }, { name: "  " }, { name: 7 }, { name: "Lead Digest" }])).toEqual(
      briefFilters([{ name: "Lead Digest" }]),
    );
  });

  it("leaves out the filter button of a Brief with filter: false, and keeps its skill", () => {
    const named = [{ name: "Weekly Report", skill: "weekly-review", filter: false }, { name: "Lead Digest" }];
    expect(briefFilters(named).map((f) => f.label)).toEqual(["All", "Lead Digest"]);
    expect(walkSkill("Weekly Report", named)).toBe("weekly-review");
  });

  it("keeps All oldest first, the order the owner works the inbox", () => {
    expect(filterInbox(inbox, ALL_FILTER).map((x) => x.file)).toEqual(inbox.map((x) => x.file));
  });

  it("shows only the Brief picked, newest first, since the newest ones are the most time sensitive", () => {
    expect(filterInbox(inbox, "Lead Digest").map((x) => x.file)).toEqual(["2026-11-29-lead.md", "2026-11-23-lead.md"]);
    expect(filterInbox(inbox, "Weekly Report").map((x) => x.file)).toEqual(["2026-11-24-report.md"]);
  });

  it("counts what each filter would show, so the number sits next to its button", () => {
    expect(filterCounts(inbox, FILTERS)).toEqual({ all: 5, "Weekly Report": 1, "Lead Digest": 2 });
    expect(filterCounts(inbox, briefFilters(undefined))).toEqual({ all: 5 });
  });
});

describe("the filter holds when a brief is archived (the owner, 2026-12-02)", () => {
  const store = () => {
    const kept = new Map<string, string>();
    return {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    };
  };

  it("gives back the filter the owner picked, so the list he returns to is the one he left", () => {
    const s = store();
    expect(savedFilter(s, FILTERS)).toBe(ALL_FILTER);
    keepFilter("Lead Digest", s);
    expect(savedFilter(s, FILTERS)).toBe("Lead Digest");
  });

  it("reads a filter that config.json no longer names as All", () => {
    const s = store();
    s.setItem("collector.briefs.filter", "Gone Watch");
    expect(savedFilter(s, FILTERS)).toBe(ALL_FILTER);
    s.setItem("collector.briefs.filter", "Lead Digest");
    expect(savedFilter(s, briefFilters(undefined))).toBe(ALL_FILTER);
  });

  it("reads All when the browser keeps no storage", () => {
    expect(savedFilter(undefined, FILTERS)).toBe(ALL_FILTER);
    expect(savedFilter(undefined, briefFilters(undefined))).toBe(ALL_FILTER);
  });
});
