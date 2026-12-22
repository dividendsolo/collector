import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { firstFreePort, frameWorld, INSTALL, localCards } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks about login, shows a summary, and opens the dashboard (collector#9)", () => {
  it("with --start-at-login yes: asks nothing, saves yes, installs the serving job, prints the summary and opens the dashboard", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "yes"], "\n");
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "yes", github: "no", ...localCards });
    expect(w.launchctl).toContain("bootstrap");
    expect(w.launchctl).toContain(path.join(w.home, "Library", "LaunchAgents", "com.example.collector.plist"));
    expect(w.stdout).toContain("Summary:");
    expect(w.stdout).toContain("[x] Start Collector when you log in: yes");
    expect(w.stdout).not.toContain("[Y/n]");
    expect(w.opened.trim()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("with --start-at-login no: saves no, calls no launchctl, starts Collector in the terminal and opens the dashboard", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\n");
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
    expect(w.launchctl).toBe("");
    expect(w.bun).toContain("start");
    expect(w.stdout).toContain("[ ] Start Collector when you log in: no");
    expect(w.opened.trim()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("keeps the other keys of an existing config when it saves the answers", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\n", '{"machines":[{"name":"laptop"}]}\n');
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({
      machines: [{ name: "laptop" }],
      container: "no",
      start_at_login: "no",
      github: "no",
      ...localCards,
    });
  });

  it("stops with the file named, and leaves a config that does not parse as it was", () => {
    const broken = '{"machines":[{"name":"laptop"}],}\n';
    const w = frameWorld(["--container", "no", "--start-at-login", "yes"], "\n", broken);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain(w.config);
    expect(w.raw()).toBe(broken);
    expect(w.launchctl).toBe("");
    expect(w.opened).toBe("");
  });

  it("reads an answer from a piped run, and an empty answer takes yes without waiting", () => {
    const no = frameWorld([], "n\nn\n\n\n\n");
    expect(no.code).toBe(0);
    expect(no.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
    expect(no.launchctl).toBe("");
    expect(no.opened.trim()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const yes = frameWorld([], "\n\n\n\n\n");
    expect(yes.code).toBe(0);
    expect(yes.cfg()).toEqual({ container: "yes", start_at_login: "yes", github: "no", ...localCards });
    expect(yes.launchctl).toContain("bootstrap");
  });

  it("asks every question in a terminal when the script itself comes down the pipe (`curl | sh`)", () => {
    const w = frameWorld([], "n\nn\n\n\n\n", undefined, { kiri: true, brew: true, piped: true, tty: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Run Collector in a container? [Y/n]");
    expect(w.stdout).toContain("Start Collector when you log in? [Y/n]");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
    expect(w.launchctl).toBe("");
    expect(w.kiri).toBe("");
  });

  it("with no terminal at all, under dash (Linux's sh), a piped install still runs instead of dying on /dev/tty", () => {
    const dash = spawnSync("which", ["dash"], { encoding: "utf8" }).stdout.trim();
    expect(dash).not.toBe("");
    const r = spawnSync(
      "python3",
      ["-c", "import os, sys\nos.setsid()\nos.execvp(sys.argv[1], sys.argv[1:])", dash, "-s", "--", "--help"],
      { input: INSTALL, encoding: "utf8" },
    );
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("--start-at-login");
    const probe = spawnSync(
      "python3",
      [
        "-c",
        "import os, sys\nos.setsid()\nos.execvp(sys.argv[1], sys.argv[1:])",
        dash,
        "-c",
        INSTALL.split("\nhere=")[0].split("\nheadless=1")[1]
          ? `set -eu\nheadless=1${INSTALL.split("\nheadless=1")[1].split("\nhere=")[0]}\necho headless=$headless`
          : "exit 9",
      ],
      { encoding: "utf8" },
    );
    expect(probe.status).toBe(0);
    expect(probe.stdout).toContain("headless=1");
  });

  it("with no terminal at all, a piped install takes the defaults and waits for nothing", () => {
    const w = frameWorld(["--start-at-login", "no"], "", undefined, { kiri: true, brew: true, piped: true });
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("[Y/n]");
    expect(w.cfg()).toMatchObject({ container: "yes", start_at_login: "no" });
  });

  it("with --port on the store's first free port, the card store takes the next one, so the two never share a port", () => {
    const port = firstFreePort();
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--port", String(port)], "\n");
    expect(w.code).toBe(0);
    const store = w.env().match(/^CARD_STORE_PORT=(\d+)$/m)?.[1];
    expect(store).toBeDefined();
    expect(store).not.toBe(String(port));
    expect(w.cfg().store.url).toBe(`http://127.0.0.1:${store}`);
    expect(w.opened.trim()).toBe(`http://127.0.0.1:${port}`);
  });

  it("in a terminal, opens every question with a divider and its section title, so each explanation sits under its own question", () => {
    const w = frameWorld(["--cards", "local"], "\n\n\n\n", undefined, {
      gh: "signed-in",
      login: "octo-user",
      tty: true,
      kiri: true,
      brew: true,
    });
    const out = w.stdout.replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g"), "");
    expect(w.code).toBe(0);
    for (const title of ["Container", "Start at login", "GitHub"]) expect(out).toMatch(new RegExp(`─── ${title} ─+`));
    const github = out.indexOf("─── GitHub");
    const explains = out.indexOf("Collector reads cards, pull requests");
    const login = out.indexOf("Start Collector when you log in?");
    expect(github).toBeGreaterThan(login);
    expect(explains).toBeGreaterThan(github);
  });

  it("with no terminal, prints no divider, so a log stays plain", () => {
    const w = frameWorld([], "\n\n\n\n\n");
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("───");
  });

  it("shows a summary whose tick the user can change before starting", () => {
    const w = frameWorld([], "n\nn\n\n\n2\ny\n\n");
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "yes", github: "no", ...localCards });
    expect(w.launchctl).toContain("bootstrap");
    expect(w.stdout).toContain("[ ] Start Collector when you log in: no");
    expect(w.stdout).toContain("[x] Start Collector when you log in: yes");
  });

  it("refuses an unknown --start-at-login value with the help, and changes nothing", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "maybe"]);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.cfg()).toBeNull();
    expect(w.launchctl).toBe("");
    expect(w.opened).toBe("");
  });
});
