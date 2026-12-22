import { describe, expect, it, vi } from "vitest";
import { frameWorld } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

const answers = ["--container", "no", "--start-at-login", "no", "--cards", "local"];
const DOWN = "\x1b[B";

describe("install.sh draws each list question as a vertical menu in a terminal", () => {
  it("services: Space takes a tick off, Enter confirms", () => {
    const w = frameWorld([...answers, "--github", "no"], "", undefined, {
      services: true,
      env: "X_BEARER_TOKEN=test-x-token\nJOG_TOKEN=test-jog-token\n",
      tty: true,
      menu: true,
      steps: [
        ["to tick", " \r"],
        ["Start Collector, or change an answer?", "\r"],
      ],
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("─── Paid services");
    expect(w.stdout).toContain("the X_BEARER_TOKEN line stays in");
    expect(w.stdout).not.toContain("Type the numbers to change");
  });

  it("sites: a site is unticked in the menu and another is typed after it", () => {
    const w = frameWorld([...answers, "--github", "no", "--services", "vercel"], "", undefined, {
      env: "VERCEL_TOKEN=test-vercel-token\n",
      sites: ["https://app-one.vercel.app", "https://two.example.com"],
      tty: true,
      menu: true,
      steps: [
        ["to tick", `${DOWN} \r`],
        ["Other sites to watch", "three.example.com\n"],
        ["Start Collector, or change an answer?", "\r"],
      ],
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("─── Sites");
    const urls = JSON.stringify(w.cfg());
    expect(urls).toContain("https://app-one.vercel.app");
    expect(urls).toContain("three.example.com");
    expect(urls).not.toContain("two.example.com");
  });

  it("projects: a repo is unticked in the menu and another is typed after it", () => {
    const w = frameWorld([...answers, "--github", "yes"], "", undefined, {
      gh: "signed-in",
      projects: ["octo-user/one", "octo-user/two"],
      tty: true,
      menu: true,
      steps: [
        ["to tick", `${DOWN} \r`],
        ["Other repos to track", "octo-user/three\n"],
        ["Start Collector, or change an answer?", "\r"],
      ],
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector lists your private GitHub repos, newest first");
    const saved = JSON.stringify(w.cfg().projects);
    expect(saved).toContain("octo-user/one");
    expect(saved).toContain("octo-user/three");
    expect(saved).not.toContain("octo-user/two");
  });

  it("status pages: Space takes the first page off, and the rest are saved", () => {
    const run = (keys: string) =>
      frameWorld([...answers, "--github", "yes", "--services", "vercel,cloudflare"], "", undefined, {
        gh: "signed-in",
        vendors: true,
        tty: true,
        menu: true,
        steps: [
          ["to tick", keys],
          ["Start Collector, or change an answer?", "\r"],
        ],
      });
    const all = run("\r");
    const fewer = run(" \r");
    expect(all.code).toBe(0);
    expect(fewer.code).toBe(0);
    expect(all.cfg().vendors.length).toBeGreaterThan(1);
    expect(fewer.stdout).toContain("─── Status pages");
    expect(fewer.cfg().vendors).toEqual(all.cfg().vendors.slice(1));
  });
});
