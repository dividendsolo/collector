import { spawnSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { frameWorld, localCards, ROOT } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks about a container and runs it in Kiri (collector#10)", () => {
  it("builds the container with the commit it holds, so the login job does not rebuild it while the dashboard opens", () => {
    const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).stdout.trim();
    const w = frameWorld(["--container", "yes", "--start-at-login", "yes"], "\n");
    expect(w.code).toBe(0);
    expect(w.kiri).toContain(`commit=${head}`);
  });

  it("with --container yes and Kiri running: answers with no prompt, builds and starts Collector in Kiri, and the summary says Kiri", () => {
    const w = frameWorld(["--container", "yes", "--start-at-login", "no"], "\n");
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "yes", start_at_login: "no", github: "no", ...localCards });
    expect(w.kiri).toContain("args=compose --profile store up -d --build collector store");
    expect(w.kiri).toMatch(/port=4\d{3}/);
    expect(w.bun).not.toMatch(/^start$/m);
    expect(w.stdout).not.toContain("[Y/n]");
    expect(w.stdout).toContain("[x] Run Collector in a container: yes (Kiri)");
    expect(w.opened.trim()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("with --start-at-login yes in Kiri: installs the container job, not the serving job", () => {
    const w = frameWorld(["--container", "yes", "--start-at-login", "yes"], "\n");
    expect(w.code).toBe(0);
    expect(w.kiri).toContain("args=compose --profile store up -d --build collector store");
    expect(w.launchctl).toContain("com.example.collector-container.plist");
    expect(w.launchctl).not.toContain("com.example.collector.plist ");
    expect(w.stdout).toContain("[x] Run Collector in a container: yes (Kiri)");
    expect(w.stdout).toContain("[x] Start Collector when you log in: yes");
  });

  it("with --container yes and Kiri missing but Homebrew present: installs Kiri with Homebrew, then runs Collector in Kiri", () => {
    const w = frameWorld(["--container", "yes", "--start-at-login", "no"], "\n", undefined, {
      kiri: false,
      brew: true,
      brewInstallsKiri: true,
    });
    expect(w.code).toBe(0);
    expect(w.brew).toContain("install kiri");
    expect(w.kiri).toContain("args=compose --profile store up -d --build collector store");
    expect(w.cfg()).toEqual({ container: "yes", start_at_login: "no", github: "no", ...localCards });
    expect(w.stdout).toContain("[x] Run Collector in a container: yes (Kiri, installed with Homebrew)");
    expect(w.opened.trim()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("with Kiri installed by Homebrew and its engine stopped: opens Kiri, waits for the engine, then runs Collector in Kiri", () => {
    const w = frameWorld(["--container", "yes", "--start-at-login", "no"], "\n", undefined, {
      kiri: false,
      brew: true,
      engine: "stopped",
    });
    expect(w.code).toBe(0);
    expect(w.brew).toContain("install kiri");
    expect(w.opened).toContain("-a Kiri");
    expect(w.kiri).toContain("args=compose --profile store up -d --build collector store");
    expect(w.stdout).toContain("Collector is running in Kiri at http://127.0.0.1:");
  });

  it("with Kiri's engine that never starts: says so and runs Collector from the folder", () => {
    const w = frameWorld(["--container", "yes", "--start-at-login", "no"], "\n", undefined, {
      kiri: true,
      brew: true,
      engine: "never",
    });
    expect(w.code).toBe(0);
    expect(w.kiri).not.toContain("args=compose");
    expect(w.stdout).toContain("Kiri's engine did not start");
    expect(w.bun).toMatch(/^start$/m);
    expect(w.stdout).toContain("Collector is running from the folder at http://127.0.0.1:");
  });

  it("with --container yes, no Kiri and no Homebrew: shows runkiri.com and runs Collector from the folder", () => {
    const w = frameWorld(["--container", "yes", "--start-at-login", "no"], "\n", undefined, {
      kiri: false,
      brew: false,
    });
    expect(w.code).toBe(0);
    expect(w.kiri).toBe("");
    expect(w.stdout).toContain("https://runkiri.com/");
    expect(w.bun).toContain("start");
    expect(w.cfg()).toEqual({ container: "yes", start_at_login: "no", github: "no", ...localCards });
    expect(w.stdout).toContain(
      "[ ] Run Collector in a container: no (from the folder; Kiri is not installed: https://runkiri.com/)",
    );
    expect(w.opened.trim()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("with --container no: asks nothing, runs Collector from the folder, and the summary says so", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\n");
    expect(w.code).toBe(0);
    expect(w.kiri).toBe("");
    expect(w.brew).toBe("");
    expect(w.bun).toContain("start");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
    expect(w.stdout).toContain("[ ] Run Collector in a container: no (from the folder)");
    expect(w.stdout).not.toContain("[Y/n]");
  });

  it("asks the container question first, and an empty answer takes yes", () => {
    const w = frameWorld([], "\ny\n\n\n\n");
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Run Collector in a container? [Y/n]");
    expect(w.cfg()).toEqual({ container: "yes", start_at_login: "yes", github: "no", ...localCards });
    expect(w.kiri).toContain("args=compose --profile store up -d --build collector store");
  });

  it("lets the summary tick change the container answer, then run in Kiri", () => {
    const w = frameWorld([], "n\nn\n\n\n1\ny\n\n");
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "yes", start_at_login: "no", github: "no", ...localCards });
    expect(w.kiri).toContain("args=compose --profile store up -d --build collector store");
    expect(w.stdout).toContain("[ ] Run Collector in a container: no (from the folder)");
    expect(w.stdout).toContain("[x] Run Collector in a container: yes (Kiri)");
  });

  it("refuses an unknown --container value with the help, and changes nothing", () => {
    const w = frameWorld(["--container", "maybe", "--start-at-login", "no"]);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.cfg()).toBeNull();
    expect(w.kiri).toBe("");
    expect(w.opened).toBe("");
  });
});
