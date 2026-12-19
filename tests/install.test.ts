import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");
const INSTALL = read("install.sh");
const README = read("README.md");
const section = (name: string) => README.split(`## ${name}`)[1].split("\n## ")[0];
const ONE_COMMAND = "curl -fsSL https://raw.githubusercontent.com/dividendsolo/collector/main/install.sh | sh";
const ours = () => /\b[\w-]+@[\w-]+\b|\.ts\.net|\/home\/\w+|tail\d{4,}/i;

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

const BUN = fs.realpathSync(spawnSync("which", ["bun"], { encoding: "utf8" }).stdout.trim());

const IN_A_TERMINAL = "import pty, sys; sys.exit(pty.spawn(sys.argv[1:]) >> 8)";

function frameWorld(
  args: string[] = [],
  input = "",
  existing?: string,
  tools: {
    kiri?: boolean;
    brew?: boolean;
    brewInstallsKiri?: boolean;
    engine?: "running" | "stopped" | "never";
    gh?: "signed-in" | "signed-out" | "missing" | "signs-in";
    login?: string;
    tty?: boolean;
  } = { kiri: true, brew: true },
) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collector-frame-")));
  const home = path.join(dir, "home");
  const bin = path.join(dir, "bin");
  const logs = path.join(dir, "logs");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(logs, { recursive: true });
  const bunLog = path.join(logs, "bun.txt");
  const launchctlLog = path.join(logs, "launchctl.txt");
  const openLog = path.join(logs, "open.txt");
  const kiriLog = path.join(logs, "kiri.txt");
  const brewLog = path.join(logs, "brew.txt");
  const ghLog = path.join(logs, "gh.txt");
  const ghMode = tools.gh ?? "missing";
  const ghSignedIn = path.join(dir, "gh-signed-in");
  if (ghMode === "signed-in") fs.writeFileSync(ghSignedIn, "on");
  const config = path.join(dir, "config.json");
  if (existing !== undefined) fs.writeFileSync(config, existing);
  const script = (name: string, body: string) => {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}`);
    fs.chmodSync(path.join(bin, name), 0o755);
  };
  const engine = path.join(dir, "engine");
  if ((tools.engine ?? "running") === "running") fs.writeFileSync(engine, "on");
  const kiriBody =
    `if [ "$1" = "engine" ] && [ "$2" = "status" ]; then [ -f ${engine} ]; exit $?; fi\n` +
    `printf 'args=%s\\n' "$*" >> ${kiriLog}\n` +
    `printf 'port=%s\\n' "\${COLLECTOR_HOST_PORT:-}" >> ${kiriLog}\n`;
  const startsEngine = tools.engine === "never" ? "" : `[ "$1" = "-a" ] && [ "$2" = "Kiri" ] && : > ${engine}\n`;
  script(
    "bun",
    `printf '%s\\n' "$*" >> ${bunLog}
if [ "$1" = "scripts/launchd.ts" ]; then
  shift
  exec ${BUN} scripts/launchd.ts "$@"
fi
if [ "$1" = "-e" ]; then
  exec ${BUN} "$@"
fi
exit 0
`,
  );
  script("launchctl", `printf '%s\\n' "$*" >> ${launchctlLog}\n`);
  script("open", `printf '%s\\n' "$*" >> ${openLog}\n${startsEngine}`);
  script("sleep", "exit 0\n");
  script("uname", "printf 'Darwin\\n'\n");
  script("xcode-select", "exit 0\n");
  if (tools.kiri !== false) script("kiri", kiriBody);
  if (tools.brew !== false) {
    const template = path.join(bin, "kiri.template");
    fs.writeFileSync(template, `#!/bin/sh\n${kiriBody}`);
    const installKiri =
      tools.brewInstallsKiri === false
        ? ""
        : `if [ "$1" = "install" ] && [ "$2" = "kiri" ]; then
  cp ${template} ${bin}/kiri
  chmod +x ${bin}/kiri
fi
`;
    script(
      "brew",
      `printf '%s\\n' "$*" >> ${brewLog}
${installKiri}exit 0
`,
    );
  }
  script(
    "gh",
    `printf '%s\\n' "$*" >> ${ghLog}
if [ ${ghMode === "missing" ? 1 : 0} = 1 ]; then
  exit 1
fi
if [ "$1" = "--version" ]; then
  printf 'gh version 2.0.0\\n'
  exit 0
fi
if [ "$1" = "auth" ] && [ "$2" = "login" ]; then
  [ -t 0 ] && [ -t 1 ] || exit 1
  printf 'First copy your one-time code: ABCD-1234\\n'
  [ ${ghMode === "signs-in" ? 1 : 0} = 1 ] && : > ${ghSignedIn}
  exit 0
fi
if [ "$1" = "api" ] && [ "$2" = "user" ]; then
  [ -f ${ghSignedIn} ] || exit 1
  printf '%s\\n' ${tools.login ?? "octo-user"}
  exit 0
fi
exit 1
`,
  );
  const command = ["/bin/sh", path.join(ROOT, "install.sh"), ...args];
  const [program, ...argv] = tools.tty ? ["python3", "-c", IN_A_TERMINAL, ...command] : command;
  const r = spawnSync(program, argv, {
    cwd: ROOT,
    encoding: "utf8",
    input,
    env: { ...process.env, HOME: home, COLLECTOR_CONFIG: config, PATH: `${bin}:/usr/bin:/bin` },
  });
  const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
  const cfg = () => (fs.existsSync(config) ? JSON.parse(fs.readFileSync(config, "utf8")) : null);
  return {
    home,
    config,
    raw: () => read(config),
    code: r.status,
    out: `${r.stdout}${r.stderr}`,
    stdout: r.stdout,
    bun: read(bunLog),
    launchctl: read(launchctlLog),
    opened: read(openLog),
    kiri: read(kiriLog),
    brew: read(brewLog),
    gh: read(ghLog),
    cfg,
  };
}

describe("install.sh asks about login, shows a summary, and opens the dashboard (collector#9)", () => {
  it("with --start-at-login yes: asks nothing, saves yes, installs the serving job, prints the summary and opens the dashboard", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "yes"]);
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "yes", github: "no" });
    expect(w.launchctl).toContain("bootstrap");
    expect(w.launchctl).toContain(path.join(w.home, "Library", "LaunchAgents", "com.example.collector.plist"));
    expect(w.stdout).toContain("Summary:");
    expect(w.stdout).toContain("[x] Start Collector when you log in: yes");
    expect(w.stdout).not.toContain("[Y/n]");
    expect(w.opened.trim()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("with --start-at-login no: saves no, calls no launchctl, starts Collector in the terminal and opens the dashboard", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"]);
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no" });
    expect(w.launchctl).toBe("");
    expect(w.bun).toContain("start");
    expect(w.stdout).toContain("[ ] Start Collector when you log in: no");
    expect(w.opened.trim()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("keeps the other keys of an existing config when it saves the answers", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "", '{"machines":[{"name":"laptop"}]}\n');
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ machines: [{ name: "laptop" }], container: "no", start_at_login: "no", github: "no" });
  });

  it("stops with the file named, and leaves a config that does not parse as it was", () => {
    const broken = '{"machines":[{"name":"laptop"}],}\n';
    const w = frameWorld(["--container", "no", "--start-at-login", "yes"], "", broken);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain(w.config);
    expect(w.raw()).toBe(broken);
    expect(w.launchctl).toBe("");
    expect(w.opened).toBe("");
  });

  it("reads an answer from a piped run, and an empty answer takes yes without waiting", () => {
    const no = frameWorld([], "n\nn\n");
    expect(no.code).toBe(0);
    expect(no.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no" });
    expect(no.launchctl).toBe("");
    expect(no.opened.trim()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const yes = frameWorld([], "");
    expect(yes.code).toBe(0);
    expect(yes.cfg()).toEqual({ container: "yes", start_at_login: "yes", github: "no" });
    expect(yes.launchctl).toContain("bootstrap");
  });

  it("shows a summary whose tick the user can change before starting", () => {
    const w = frameWorld([], "n\nn\n2\ny\n\n");
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "yes", github: "no" });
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
  it("with --container yes and Kiri running: answers with no prompt, builds and starts Collector in Kiri, and the summary says Kiri", () => {
    const w = frameWorld(["--container", "yes", "--start-at-login", "no"]);
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "yes", start_at_login: "no", github: "no" });
    expect(w.kiri).toContain("args=compose up -d --build collector");
    expect(w.kiri).toMatch(/port=4\d{3}/);
    expect(w.bun).not.toMatch(/^start$/m);
    expect(w.stdout).not.toContain("[Y/n]");
    expect(w.stdout).toContain("[x] Run Collector in a container: yes (Kiri)");
    expect(w.opened.trim()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("with --start-at-login yes in Kiri: installs the container job, not the serving job", () => {
    const w = frameWorld(["--container", "yes", "--start-at-login", "yes"]);
    expect(w.code).toBe(0);
    expect(w.kiri).toContain("args=compose up -d --build collector");
    expect(w.launchctl).toContain("com.example.collector-container.plist");
    expect(w.launchctl).not.toContain("com.example.collector.plist ");
    expect(w.stdout).toContain("[x] Run Collector in a container: yes (Kiri)");
    expect(w.stdout).toContain("[x] Start Collector when you log in: yes");
  });

  it("with --container yes and Kiri missing but Homebrew present: installs Kiri with Homebrew, then runs Collector in Kiri", () => {
    const w = frameWorld(["--container", "yes", "--start-at-login", "no"], "", undefined, {
      kiri: false,
      brew: true,
      brewInstallsKiri: true,
    });
    expect(w.code).toBe(0);
    expect(w.brew).toContain("install kiri");
    expect(w.kiri).toContain("args=compose up -d --build collector");
    expect(w.cfg()).toEqual({ container: "yes", start_at_login: "no", github: "no" });
    expect(w.stdout).toContain("[x] Run Collector in a container: yes (Kiri, installed with Homebrew)");
    expect(w.opened.trim()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("with Kiri installed by Homebrew and its engine stopped: opens Kiri, waits for the engine, then runs Collector in Kiri", () => {
    const w = frameWorld(["--container", "yes", "--start-at-login", "no"], "", undefined, {
      kiri: false,
      brew: true,
      engine: "stopped",
    });
    expect(w.code).toBe(0);
    expect(w.brew).toContain("install kiri");
    expect(w.opened).toContain("-a Kiri");
    expect(w.kiri).toContain("args=compose up -d --build collector");
    expect(w.stdout).toContain("Collector is running in Kiri at http://127.0.0.1:");
  });

  it("with Kiri's engine that never starts: says so and runs Collector from the folder", () => {
    const w = frameWorld(["--container", "yes", "--start-at-login", "no"], "", undefined, {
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
    const w = frameWorld(["--container", "yes", "--start-at-login", "no"], "", undefined, {
      kiri: false,
      brew: false,
    });
    expect(w.code).toBe(0);
    expect(w.kiri).toBe("");
    expect(w.stdout).toContain("https://runkiri.com/");
    expect(w.bun).toContain("start");
    expect(w.cfg()).toEqual({ container: "yes", start_at_login: "no", github: "no" });
    expect(w.stdout).toContain(
      "[ ] Run Collector in a container: no (from the folder; Kiri is not installed: https://runkiri.com/)",
    );
    expect(w.opened.trim()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("with --container no: asks nothing, runs Collector from the folder, and the summary says so", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"]);
    expect(w.code).toBe(0);
    expect(w.kiri).toBe("");
    expect(w.brew).toBe("");
    expect(w.bun).toContain("start");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no" });
    expect(w.stdout).toContain("[ ] Run Collector in a container: no (from the folder)");
    expect(w.stdout).not.toContain("[Y/n]");
  });

  it("asks the container question first, and an empty answer takes yes", () => {
    const w = frameWorld([], "\ny\n");
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Run Collector in a container? [Y/n]");
    expect(w.cfg()).toEqual({ container: "yes", start_at_login: "yes", github: "no" });
    expect(w.kiri).toContain("args=compose up -d --build collector");
  });

  it("lets the summary tick change the container answer, then run in Kiri", () => {
    const w = frameWorld([], "n\nn\n1\ny\n\n");
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "yes", start_at_login: "no", github: "no" });
    expect(w.kiri).toContain("args=compose up -d --build collector");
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
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "y\n", undefined, {
      gh: "signed-in",
      login: "octo-user",
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Use the GitHub account gh is signed in to, octo-user? [Y/n]");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes" });
    expect(w.stdout).toContain("[x] Use the GitHub account gh is signed in to, octo-user: yes");
  });

  it("with gh signed in and no answer: yes, the default", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "", undefined, {
      gh: "signed-in",
      login: "octo-user",
    });
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes" });
  });

  it("with --github yes and gh signed in: answers with no prompt and names the login on the summary", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "yes"], "", undefined, {
      gh: "signed-in",
      login: "octo-user",
    });
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes" });
    expect(w.stdout).not.toContain("[Y/n]");
    expect(w.stdout).toContain("[x] Use the GitHub account gh is signed in to, octo-user: yes");
  });

  it("with --github no: saves it and names what Collector will not show", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "no"], "", undefined, {
      gh: "signed-in",
      login: "octo-user",
    });
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no" });
    expect(w.stdout).toContain(
      "GitHub stays off: no cards, pull requests, merges, CI, deploys or Actions minutes warning",
    );
    expect(w.stdout).toContain("[ ] Use GitHub: no");
    expect(w.stdout).not.toContain("Use the GitHub account");
  });

  it("with gh signed out: says gh is not signed in, offers gh auth login, and turns GitHub off", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "", undefined, { gh: "signed-out" });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("gh is not signed in");
    expect(w.stdout).toContain("Run gh auth login, then run this install again.");
    expect(w.gh).not.toContain("auth login");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no" });
  });

  it("with gh signed out in a terminal: offers gh auth login, shows what gh prints, then asks for the account", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\ny\n", undefined, {
      gh: "signs-in",
      login: "octo-user",
      tty: true,
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Sign in now with gh auth login? [Y/n]");
    expect(w.gh).toContain("auth login");
    expect(w.stdout).toContain("First copy your one-time code: ABCD-1234");
    expect(w.stdout).toContain("Use the GitHub account gh is signed in to, octo-user? [Y/n]");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes" });
  });

  it("with gh signed out in a terminal: a no to the sign-in runs no gh auth login and turns GitHub off", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "n\n", undefined, {
      gh: "signs-in",
      tty: true,
    });
    expect(w.code).toBe(0);
    expect(w.gh).not.toContain("auth login");
    expect(w.stdout).toContain("GitHub stays off");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no" });
  });

  it("with a gh auth login that does not finish: says so and turns GitHub off", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\n", undefined, {
      gh: "signed-out",
      tty: true,
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("First copy your one-time code: ABCD-1234");
    expect(w.stdout).toContain("gh auth login did not finish");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no" });
  });

  it("with gh not installed: says where gh comes from, names what stays empty, and saves no", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "", undefined, { gh: "missing" });
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no" });
    expect(w.stdout).toContain("https://cli.github.com/");
    expect(w.stdout).toContain(
      "GitHub stays off: no cards, pull requests, merges, CI, deploys or Actions minutes warning",
    );
    expect(w.stdout).not.toContain("Use the GitHub account");
    expect(w.gh.trim()).toBe("--version");
  });

  it("lets the summary tick change the GitHub answer, then saves it", () => {
    const w = frameWorld([], "n\nn\nn\n3\ny\n\n", undefined, { gh: "signed-in", login: "octo-user" });
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes" });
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
