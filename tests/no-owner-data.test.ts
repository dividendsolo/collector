import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { type CrewMachine, crewRows } from "@/lib/crew";
import { projectRepos } from "@/lib/server/config";
import { aiToasts } from "@/lib/toasts";

const ROOT = process.cwd();
const DIRS = ["app", "lib", "components", "readers", "scripts", "store"];
const FILES = ["collect.py", "fallbacks.py"];
const OWNER = /dividendsolo|waiting-crew|nousresearch|claude\.ai\/settings/i;
const PRODUCT_LINKS = new Set(["components/edition.tsx"]);

const walk = (root: string): string[] => {
  const found: string[] = [];
  for (const entry of readdirSync(root)) {
    const full = path.join(root, entry);
    if (statSync(full).isDirectory()) found.push(...walk(full));
    else found.push(full);
  }
  return found;
};

const sources = (): string[] => [
  ...DIRS.flatMap((dir) => walk(path.join(ROOT, dir))).map((file) => path.relative(ROOT, file)),
  ...FILES.filter((file) => statSync(path.join(ROOT, file)).isFile()),
];

describe("a user's own data lives in that user's config, never in the code (collector#5)", () => {
  it("names no owner, no owner's profile and no owner's provider page in the code it ships", () => {
    const offenders = sources()
      .filter((file) => !PRODUCT_LINKS.has(file))
      .filter((file) => OWNER.test(readFileSync(path.join(ROOT, file), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("lists the product's own GitHub link as the one product link the code may hold", () => {
    expect(readFileSync(path.join(ROOT, "components/edition.tsx"), "utf8")).toContain(
      "github.com/dividendsolo/collector",
    );
  });
});

describe("an install with no config", () => {
  const machine = (crew: Record<string, unknown>, jobs: unknown[]) =>
    ({ name: "box", jobs, crew: { paused: false, slots: [], ...crew } }) as unknown as CrewMachine;
  const job = (name: string, profile: string) => ({
    scheduler: "Hermes",
    name,
    profile,
    agent: true,
    schedule_raw: "every 60m",
  });

  it("draws no waiting crew row, because no profile is named as the waiting one", () => {
    expect(crewRows([machine({}, [job("waiter", "waiter")])]).map((r) => r.position)).toEqual([]);
  });

  it("draws the waiting crew row from the profile the config names", () => {
    const rows = crewRows([machine({ waiting_profile: "waiter" }, [job("waiter", "waiter")])]);
    expect(rows.map((r) => r.position)).toEqual(["waiting crew"]);
  });

  it("gives an AI alert no button when the config names no link", () => {
    const [t] = aiToasts([{ provider: "nous", low: true, out: true, left: "$0.00" }]);
    expect(t.title).toBe("Nous credits are out");
    expect(t.action).toBeUndefined();
  });

  it("takes the AI alert button's address from the row the config filled", () => {
    const [t] = aiToasts([{ provider: "nous", low: true, out: true, left: "$0.00", link: "https://ai.example" }]);
    expect(t.action).toEqual({ label: "Top up", url: "https://ai.example" });
  });

  it("lists no project", () => {
    expect(projectRepos({})).toEqual([]);
  });
});
