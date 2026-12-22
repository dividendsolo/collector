import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  CARD_STORE_URL,
  firstFreePort,
  frameWorld,
  INSTALL,
  localCards,
  ONE_COMMAND,
  ours,
  README,
  ROOT,
  read,
  section,
  storeOn,
} from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh", () => {
  it("is a valid sh script, and prints its help read from a pipe (`curl | sh`)", () => {
    expect(spawnSync("sh", ["-n", path.join(ROOT, "install.sh")], { encoding: "utf8" }).status).toBe(0);
    const piped = spawnSync("sh", ["-s", "--", "--help"], { input: INSTALL, encoding: "utf8" });
    expect(piped.status).toBe(0);
    expect(piped.stdout).toContain(ONE_COMMAND);
    expect(piped.stdout).toContain("--no-install-bun");
    expect(piped.stdout).toContain("--start-at-login");
    expect(piped.stdout).toContain("--container");
    expect(piped.stdout).toContain("--github");
    expect(piped.stdout).toContain("--name");
  });
  it("refuses an option it does not know, with the help, and exits non-zero", () => {
    const bad = spawnSync("sh", [path.join(ROOT, "install.sh"), "--nonsense"], { cwd: ROOT, encoding: "utf8" });
    expect(bad.status).toBeGreaterThan(0);
    expect(bad.stderr).toContain("unknown option: --nonsense");
  });
  it("holds no path, host, user or job name that only exists on our own machines", () => {
    expect(INSTALL).not.toMatch(ours());
    expect(INSTALL).not.toMatch(/\/Users\//);
    expect(INSTALL).not.toMatch(/dividendsolo\.com/);
  });
  it("reads the repo from the checkout it is run in, and clones into the user's own home otherwise", () => {
    expect(INSTALL).toContain("is_checkout");
    expect(INSTALL).toContain("$HOME/collector");
    expect(INSTALL).toContain("COLLECTOR_DIR");
  });
  it("uses the port the app reads, and starts the app the app's own way", () => {
    expect(INSTALL).toContain("COLLECTOR_PORT");
    expect(INSTALL).toContain("bun start");
  });
  it("installs the folder it is run from, even as `sh install.sh` with no path in `$0`", () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collector-install-")));
    fs.writeFileSync(path.join(dir, "install.sh"), INSTALL);
    for (const file of ["package.json", "collect.py"]) fs.writeFileSync(path.join(dir, file), "{}");
    const bin = path.join(dir, "bin");
    fs.mkdirSync(bin);
    const python = spawnSync("python3", ["-c", "import sys; print(sys.executable)"], {
      encoding: "utf8",
    }).stdout.trim();
    fs.symlinkSync(python, path.join(bin, "python3"));
    const out = spawnSync("/bin/sh", ["install.sh", "--no-install-bun"], {
      cwd: dir,
      encoding: "utf8",
      env: { PATH: bin, HOME: dir, NODE_ENV: "test" },
    });
    expect(out.stdout).toContain(`Collector is here: ${dir}`);
    expect(out.stderr).toContain("bun is not installed");
    const piped = spawnSync("/bin/sh", ["-s", "--", "--dir", path.join(dir, "a-repo")], {
      input: INSTALL,
      cwd: fs.mkdtempSync(path.join(os.tmpdir(), "collector-install-")),
      encoding: "utf8",
      env: { PATH: bin, HOME: dir, NODE_ENV: "test", COLLECTOR_REPO_URL: "https://example.invalid/collector.git" },
    });
    expect(piped.stdout).not.toContain("Collector is here");
    expect(piped.stderr).toContain("git is needed to download Collector");
  });
  it("names the Command Line Tools on a Mac that has none, so the clone it is about to try is not a mystery", () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collector-install-")));
    fs.writeFileSync(path.join(dir, "install.sh"), INSTALL);
    for (const file of ["package.json", "collect.py"]) fs.writeFileSync(path.join(dir, file), "{}");
    const bin = path.join(dir, "bin");
    fs.mkdirSync(bin);
    for (const [name, body] of [
      ["uname", "#!/bin/sh\necho Darwin\n"],
      ["xcode-select", "#!/bin/sh\nexit 1\n"],
    ]) {
      fs.writeFileSync(path.join(bin, name), body);
      fs.chmodSync(path.join(bin, name), 0o755);
    }
    const out = spawnSync("/bin/sh", ["install.sh", "--no-install-bun"], {
      cwd: dir,
      encoding: "utf8",
      env: { PATH: bin, HOME: dir, NODE_ENV: "test" },
    });
    expect(out.stdout).toContain("no Command Line Tools");
    expect(out.stdout).toContain("xcode-select --install");
    expect(INSTALL).toContain("xcode-select --install");
  });
});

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

describe("install.sh asks about GitHub, and a no keeps Collector off it (collector#11)", () => {
  it("with gh signed in: asks to use the account by name, saves yes, and the summary ticks it", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "y\n\n", undefined, {
      gh: "signed-in",
      login: "octo-user",
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Use the GitHub account gh is signed in to, octo-user? [Y/n]");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes", ...localCards });
    expect(w.stdout).toContain("[x] Use the GitHub account gh is signed in to, octo-user: yes");
  });

  it("with gh signed in and no answer: yes, the default", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\n\n", undefined, {
      gh: "signed-in",
      login: "octo-user",
    });
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes", ...localCards });
  });

  it("with --github yes and gh signed in: answers with no prompt and names the login on the summary", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "yes"], "\n", undefined, {
      gh: "signed-in",
      login: "octo-user",
    });
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes", ...localCards });
    expect(w.stdout).not.toContain("[Y/n]");
    expect(w.stdout).toContain("[x] Use the GitHub account gh is signed in to, octo-user: yes");
  });

  it("with --github no: saves it and names what Collector will not show", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "no"], "\n", undefined, {
      gh: "signed-in",
      login: "octo-user",
    });
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
    expect(w.stdout).toContain(
      "GitHub stays off: no cards, pull requests, merges, CI, deploys or Actions minutes warning",
    );
    expect(w.stdout).toContain("[ ] Use GitHub: no");
    expect(w.stdout).not.toContain("Use the GitHub account");
  });

  it("with gh signed out: says gh is not signed in, offers gh auth login, and turns GitHub off", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\n", undefined, { gh: "signed-out" });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("gh is not signed in");
    expect(w.stdout).toContain("Run gh auth login, then run this install again.");
    expect(w.gh).not.toContain("auth login");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
  });

  it("with gh signed out in a terminal: offers gh auth login, shows what gh prints, then asks for the account", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\ny\n\n", undefined, {
      gh: "signs-in",
      login: "octo-user",
      tty: true,
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Sign in now with gh auth login? [Y/n]");
    expect(w.gh).toContain("auth login");
    expect(w.stdout).toContain("First copy your one-time code: ABCD-1234");
    expect(w.stdout).toContain("Use the GitHub account gh is signed in to, octo-user? [Y/n]");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes", ...localCards });
  });

  it("with gh signed out in a terminal: a no to the sign-in runs no gh auth login and turns GitHub off", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "n\n\n", undefined, {
      gh: "signs-in",
      tty: true,
    });
    expect(w.code).toBe(0);
    expect(w.gh).not.toContain("auth login");
    expect(w.stdout).toContain("GitHub stays off");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
  });

  it("with a gh auth login that does not finish: says so and turns GitHub off", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\n\n", undefined, {
      gh: "signed-out",
      tty: true,
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("First copy your one-time code: ABCD-1234");
    expect(w.stdout).toContain("gh auth login did not finish");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
  });

  it("with gh not installed: says where gh comes from, names what stays empty, and saves no", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\n", undefined, { gh: "missing" });
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
    expect(w.stdout).toContain("https://cli.github.com/");
    expect(w.stdout).toContain(
      "GitHub stays off: no cards, pull requests, merges, CI, deploys or Actions minutes warning",
    );
    expect(w.stdout).not.toContain("Use the GitHub account");
    expect(w.gh.trim()).toBe("--version");
  });

  it("lets the summary tick change the GitHub answer, then saves it", () => {
    const w = frameWorld([], "n\nn\nn\n\n\n3\ny\n\n", undefined, { gh: "signed-in", login: "octo-user" });
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes", ...localCards });
    expect(w.stdout).toContain("[ ] Use GitHub: no");
    expect(w.stdout).toContain("[x] Use the GitHub account gh is signed in to, octo-user: yes");
  });

  it("refuses an unknown --github value with the help, and changes nothing", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "maybe"]);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.cfg()).toBeNull();
    expect(w.opened).toBe("");
  });
});

describe("install.sh asks where the cards live (collector#12)", () => {
  it("with --cards local: saves a store on this Mac, its key in .env, and starts the store from the folder", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"]);
    expect(w.code).toBe(0);
    expect(w.cfg().cards).toBe("local");
    expect(w.cfg().store).toEqual({ url: expect.stringMatching(CARD_STORE_URL), key: "CARD_STORE_KEY" });
    expect(w.cfg().board).toBeUndefined();
    const key = /^CARD_STORE_KEY=(\S+)$/m.exec(w.env())?.[1] ?? "";
    expect(key).toHaveLength(48);
    expect(w.env()).toContain(`CARD_STORE_KEYS={"this-mac":"${key}"}`);
    expect(w.env()).toContain(`CARD_STORE_DB=${path.join(path.dirname(w.config), "cards.db")}`);
    expect(w.bun).toContain("store/server.ts");
    expect(w.stdout).toContain("[x] Cards live: a card store on this Mac");
    expect(w.stdout).not.toContain(key);
  });

  it("writes the store's key to a .env only this account can read", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"]);
    expect(w.code).toBe(0);
    expect(fs.statSync(w.envPath).mode & 0o777).toBe(0o600);
  });

  it("with --cards local and start-at-login yes: the login job starts the store, and the install starts no second copy", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "yes", "--github", "no", "--cards", "local"]);
    expect(w.code).toBe(0);
    expect(w.launchctl).toContain("com.example.collector-store.plist");
    expect(w.bun).toContain("--store");
    expect(w.bun).not.toContain("store/server.ts");
  });

  it("with --cards github: saves GitHub issues as the source, no store, and starts no store", () => {
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "yes", "--cards", "github"],
      "",
      undefined,
      {
        gh: "signed-in",
        login: "octo-user",
      },
    );
    expect(w.code).toBe(0);
    expect(w.cfg().cards).toBe("github");
    expect(w.cfg().store).toBeUndefined();
    expect(w.cfg().board.lanes["needs-triage"]).toBeNull();
    expect(w.cfg().board.label_repos).toEqual(["octo-user/one", "octo-user/two"]);
    expect(w.gh).toContain("repo list octo-user");
    expect(w.env()).not.toContain("CARD_STORE_KEY");
    expect(w.bun).not.toContain("store/server.ts");
    expect(w.stdout).toContain("[x] Cards live: GitHub issues");
  });

  it("with --cards github and a board that already names its repos: keeps them", () => {
    const existing = JSON.stringify({
      board: { lanes: { "needs-info": null }, priorities: {}, label_repos: ["mine/kept"] },
    });
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "yes", "--cards", "github"],
      "",
      existing,
      { gh: "signed-in", login: "octo-user" },
    );
    expect(w.code).toBe(0);
    expect(w.cfg().board.label_repos).toEqual(["mine/kept"]);
  });

  it("a re-run that moves the cards from the store on this Mac to GitHub: drops the store and writes the first board", () => {
    const existing = JSON.stringify({
      cards: "local",
      store: { url: "http://127.0.0.1:4100", key: "CARD_STORE_KEY" },
    });
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "yes", "--cards", "github"],
      "",
      existing,
      { gh: "signed-in", login: "octo-user" },
    );
    expect(w.code).toBe(0);
    expect(w.cfg().cards).toBe("github");
    expect(w.cfg().store).toBeUndefined();
    expect(w.cfg().board.lanes["needs-triage"]).toBeNull();
    expect(w.cfg().board.label_repos).toEqual(["octo-user/one", "octo-user/two"]);
  });

  it("with --container yes and --cards local: the collector container gets the key the store got", () => {
    const w = frameWorld(["--container", "yes", "--start-at-login", "no", "--github", "no", "--cards", "local"]);
    expect(w.code).toBe(0);
    const key = /^CARD_STORE_KEY=(\S+)$/m.exec(w.env())?.[1] ?? "";
    expect(key).toHaveLength(48);
    expect(w.kiri).toContain(`card_store_key=${key}`);
    expect(w.kiri).toContain(`card_store_keys={"this-mac":"${key}"}`);
    expect(w.cfg().store.url).toBe("http://store:4100");
  });

  it("compose gives the collector container the checkout's own .env and the store's key", () => {
    const compose = read("compose.yaml");
    const collector = compose.split("\n  collector:\n")[1];
    expect(collector).toContain("COLLECTOR_ENV: ${COLLECTOR_ENV:-/run/collector-checkout/.env}");
    expect(collector).toContain("CARD_STORE_KEY: ${CARD_STORE_KEY:-}");
    expect(collector).toContain("- .:/run/collector-checkout:ro");
    expect(compose).not.toContain("code/collector/.env");
  });

  it("answers GitHub issues with a store on this Mac when GitHub is off, and says why", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "github"]);
    expect(w.code).toBe(0);
    expect(w.cfg().cards).toBe("local");
    expect(w.stdout).toContain("Collector is not reading GitHub, so the cards live in a store on this Mac.");
  });

  it("with --cards server: reads the store with its key, then saves the address and the key in .env", async () => {
    const key = "0123456789abcdef0123456789abcdef";
    const store = await storeOn(key);
    const w = frameWorld([
      "--container",
      "no",
      "--start-at-login",
      "no",
      "--github",
      "no",
      "--cards",
      "server",
      "--card-store-url",
      `http://127.0.0.1:${store.port}`,
      "--card-store-key",
      key,
    ]);
    await store.close();
    expect(w.code).toBe(0);
    expect(w.cfg().cards).toBe("server");
    expect(w.cfg().store).toEqual({ url: `http://127.0.0.1:${store.port}`, key: "CARD_STORE_KEY" });
    expect(w.env()).toContain(`CARD_STORE_KEY=${key}`);
    expect(w.env()).not.toContain("CARD_STORE_KEYS");
    expect(w.stdout).toContain(`The card store at http://127.0.0.1:${store.port} answers`);
    expect(w.stdout).toContain(`[x] Cards live: the card store at http://127.0.0.1:${store.port}`);
    expect(w.bun).not.toContain("store/server.ts");
  });

  it("with --cards server and a store that refuses the key: stops, names the store, and saves nothing", async () => {
    const store = await storeOn("another-machines-key-0000");
    const w = frameWorld([
      "--container",
      "no",
      "--start-at-login",
      "no",
      "--cards",
      "server",
      "--card-store-url",
      `http://127.0.0.1:${store.port}`,
      "--card-store-key",
      "0000000000000000not-this-one",
    ]);
    await store.close();
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("refused the key (401)");
    expect(w.cfg()).toBeNull();
  });

  it("with --cards server and no address or key: stops and says what a server store needs, and changes nothing", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--cards", "server"]);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("a card store on a server needs its address");
    expect(w.cfg()).toBeNull();
  });

  it("refuses a --cards value it does not know, with the help, and changes nothing", () => {
    const w = frameWorld(["--container", "no", "--cards", "cloud"]);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.cfg()).toBeNull();
  });
});

describe("install.sh stops on end of input (collector#27)", () => {
  it("in a terminal with --cards server and input ending before the address: exits non-zero with a no answer message in under 5 s", () => {
    const started = Date.now();
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "server"],
      "\u0004",
      undefined,
      { tty: true },
    );
    const elapsed = Date.now() - started;
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("no answer");
    expect(elapsed).toBeLessThan(5_000);
  });

  it("fails a frameWorld child that never exits after 20 s, with its stdout and stderr in the message", () => {
    const started = Date.now();
    let message = "";
    try {
      frameWorld(["--container", "no", "--start-at-login", "no"], "", undefined, { hang: "bun", timeout: 20_000 });
    } catch (error) {
      message = (error as Error).message;
    }
    const elapsed = Date.now() - started;
    expect(message).toContain("waiting for an answer");
    expect(message).toContain("stdout:");
    expect(message).toContain("stderr:");
    expect(elapsed).toBeGreaterThanOrEqual(18_000);
    expect(elapsed).toBeLessThan(30_000);
  }, 40_000);
});

describe("README, for a stranger", () => {
  it("shows a screenshot of the main page, and the file is committed beside it", () => {
    const [, src = ""] = README.match(/!\[[^\]]*\]\((docs\/[\w./-]+)\)/) ?? [];
    expect(src).not.toBe("");
    const file = path.join(ROOT, src);
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.statSync(file).size).toBeGreaterThan(2000);
  });
  it("gives one install command, and every command it names runs on a machine that is not ours", () => {
    const install = section("Install");
    expect(install).toContain(ONE_COMMAND);
    expect(install).not.toMatch(ours());
    expect(install).not.toMatch(/\/Users\//);
  });
  it("opens with what it is and who it is for", () => {
    const lede = README.split("## ")[0];
    expect(lede).toMatch(/One local page that shows every cron job and every agent run/);
    expect(lede).toMatch(/for one person running several agents/);
  });
  it("documents the two settings cards, `statuses` and `watch`, with their shape", () => {
    const settings = section("Settings");
    expect(settings).toContain("`statuses`");
    expect(settings).toContain("`watch`");
    expect(settings).toMatch(/waiting.*working.*done/s);
    expect(settings).toContain('"heartbeat"');
    expect(settings).toContain("check:config");
  });
  it("tells a reader with no agent crew where to start", () => {
    expect(README).toMatch(/no agent crew yet/i);
    expect(README).toContain("https://github.com/NousResearch/hermes-agent");
  });
});
