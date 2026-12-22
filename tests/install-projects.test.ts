import { describe, expect, it, vi } from "vitest";
import { badConfigValues } from "@/lib/server/config";
import { frameWorld } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks which repos are products (collector#19)", () => {
  const answers = [
    "--container",
    "no",
    "--start-at-login",
    "no",
    "--github",
    "yes",
    "--cards",
    "local",
    "--ai-usage",
    "none",
    "--machines",
    "none",
    "--services",
    "none",
    "--sites",
    "example.com",
  ];
  const repos = ["octo-user/example", "octo-user/library", "octo-user/dotfiles"];
  const world = { gh: "signed-in" as const, projects: repos };

  it("lists only private repos: a public repo is not offered as a product", () => {
    const w = frameWorld([...answers], "\n", undefined, world);
    expect(w.code).toBe(0);
    const listCall = w.gh.split("\n").find((l) => l.startsWith("repo list") && l.includes("pushedAt"));
    expect(listCall).toContain("--visibility private");
  });

  it("lists the repos newest first with the site each name matches, ticks them, and saves them as projects in config.json", () => {
    const w = frameWorld([...answers], "\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.gh).toContain("sort_by(.pushedAt)");
    expect(w.stdout).toContain(
      "Collector lists your private GitHub repos, newest first, and the site each one serves:",
    );
    expect(w.stdout).toContain("  1. [x] octo-user/example (example.com)");
    expect(w.stdout).toContain("  2. [x] octo-user/library");
    expect(w.stdout).toContain("  3. [x] octo-user/dotfiles");
    expect(w.stdout.indexOf("octo-user/example")).toBeLessThan(w.stdout.indexOf("octo-user/library"));
    expect(w.stdout).toContain("Track your products: 3 repos");
    expect(w.cfg().projects).toEqual({
      "octo-user/example": {},
      "octo-user/library": {},
      "octo-user/dotfiles": {},
    });
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("unticks a repo by its number, and adds a repo typed at the prompt as owner/name", () => {
    const w = frameWorld([...answers], "3,octo-user/extra\n", undefined, world);
    expect(w.code).toBe(0);
    expect(Object.keys(w.cfg().projects)).toEqual(["octo-user/example", "octo-user/library", "octo-user/extra"]);
  });

  it("with --github no: asks nothing about repos, and writes no project", () => {
    const noGithub = answers.map((answer) => (answer === "yes" ? "no" : answer));
    const w = frameWorld(noGithub, "\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector lists your GitHub repos");
    expect(w.cfg().projects).toBeUndefined();
  });

  it("answers with no prompt from --projects, and writes only the repos it names", () => {
    const w = frameWorld([...answers, "--projects", "octo-user/two,octo-user/example"], "", undefined, world);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector lists your GitHub repos");
    expect(w.cfg().projects).toEqual({ "octo-user/two": {}, "octo-user/example": {} });
  });

  it("with --projects none on a config that holds a project: removes it, as the answer none at the prompt does", () => {
    const existing = `${JSON.stringify({ projects: { "octo-user/example": { hosting: "vercel" } } })}\n`;
    const w = frameWorld([...answers, "--projects", "none"], "", existing, world);
    expect(w.code).toBe(0);
    expect(w.cfg().projects).toBeUndefined();
    expect(w.stdout).toContain("[ ] Track your products: no");
  });

  it("keeps a kept repo's own stage and hosting, as the config already holds them", () => {
    const stage = { hosting: "vercel", stage: { name: "first-100", customers: 3 } };
    const existing = `${JSON.stringify({ projects: { "octo-user/example": stage } })}\n`;
    const w = frameWorld([...answers, "--projects", "octo-user/example"], "", existing, world);
    expect(w.code).toBe(0);
    expect(w.cfg().projects).toEqual({ "octo-user/example": stage });
  });

  it("refuses a --projects value that is not owner/name, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--projects", "example"], "", undefined, world);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--projects needs");
    expect(w.cfg()).toBeNull();
  });
});
