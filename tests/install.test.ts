import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { timingException } from "./timing-exception";

const ROOT = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");
const INSTALL = read("install.sh");
const README = read("README.md");
const section = (name: string) => README.split(`## ${name}`)[1].split("\n## ")[0];

import { readableProviders } from "@/lib/server/ai";
import { badConfigValues, machinesOf } from "@/lib/server/config";
import { parseEnv } from "@/lib/server/env";
import { warnings } from "@/lib/server/warnings";

const ONE_COMMAND = "curl -fsSL https://raw.githubusercontent.com/dividendsolo/collector/main/install.sh | sh";
const ours = () => /\.ts\.net|\/Users\/|\/home\/\w+|tail\d{4,}/i;
const CARD_STORE_URL = /^http:\/\/(127\.0\.0\.1|store):4\d{3}$/;
const localCards = { cards: "local", store: { url: expect.stringMatching(CARD_STORE_URL), key: "CARD_STORE_KEY" } };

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

const BUN = fs.realpathSync(spawnSync("which", ["bun"], { encoding: "utf8" }).stdout.trim());

const IN_A_TERMINAL = [
  "import os, pty, select, sys",
  "pid, fd = pty.fork()",
  "if pid == 0: os.execvp(sys.argv[1], sys.argv[1:])",
  "stdin_open = True",
  "status = None",
  "while True:",
  "  rfds = [fd] + ([0] if stdin_open and status is None else [])",
  "  ready, _, _ = select.select(rfds, [], [], 0.05)",
  "  if fd in ready:",
  "    try: data = os.read(fd, 1024)",
  '    except OSError: data = b""',
  "    if not data: break",
  "    os.write(1, data)",
  "  if 0 in ready:",
  "    data = os.read(0, 1024)",
  "    if not data: stdin_open = False",
  "    else:",
  "      try: os.write(fd, data)",
  "      except OSError: pass",
  "  if status is None:",
  "    done, st = os.waitpid(pid, os.WNOHANG)",
  "    if done: status = st",
  "if status is None: _, status = os.waitpid(pid, 0)",
  "sys.exit(os.WEXITSTATUS(status) if os.WIFEXITED(status) else 1)",
].join("\n");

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
    hermes?: { jobs: number; profiles: number };
    foreman?: boolean | string;
    scheduled?: { cron: number; launchd: number };
    ssh?: { config: string; answers: string[] };
    ai?: { found?: string[] };
    services?: boolean;
    sites?: string[];
    projects?: string[];
    vendors?: boolean;
    payments?: boolean;
    env?: string;
    hang?: string;
    timeout?: number;
    account?: string;
    name?: boolean;
    piped?: boolean;
    menu?: boolean;
    xcodeEats?: boolean;
  } = { kiri: true, brew: true },
) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collector-frame-")));
  const home = path.join(dir, "home");
  const bin = path.join(dir, "bin");
  const logs = path.join(dir, "logs");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(logs, { recursive: true });
  const hermesHome = path.join(home, ".hermes");
  if (tools.hermes) {
    fs.mkdirSync(path.join(hermesHome, "cron"), { recursive: true });
    fs.writeFileSync(path.join(hermesHome, "config.yaml"), "model: some-model\n");
    const job = (i: number) => ({ id: `job-${i}`, name: `job ${i}`, enabled: true, state: "scheduled" });
    fs.writeFileSync(
      path.join(hermesHome, "cron", "jobs.json"),
      JSON.stringify({ jobs: Array.from({ length: tools.hermes.jobs }, (_, i) => job(i)) }),
    );
    for (let i = 0; i < tools.hermes.profiles - 1; i++) {
      const profile = path.join(hermesHome, "profiles", `profile-${i}`);
      fs.mkdirSync(path.join(profile, "cron"), { recursive: true });
      fs.writeFileSync(path.join(profile, "config.yaml"), "model: some-model\n");
      fs.writeFileSync(path.join(profile, "cron", "jobs.json"), JSON.stringify({ jobs: [] }));
    }
  }
  if (tools.scheduled) {
    const agents = path.join(home, "Library", "LaunchAgents");
    fs.mkdirSync(agents, { recursive: true });
    for (let i = 0; i < tools.scheduled.launchd; i++)
      fs.writeFileSync(path.join(agents, `local.job-${i}.plist`), "<plist/>");
  }
  if (tools.foreman === true) fs.mkdirSync(path.join(hermesHome, "foreman"), { recursive: true });
  if (typeof tools.foreman === "string") fs.mkdirSync(path.join(home, tools.foreman), { recursive: true });
  const bunLog = path.join(logs, "bun.txt");
  const sitesLog = path.join(logs, "sites.txt");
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
  const envPath = path.join(dir, "env");
  if (tools.env !== undefined) fs.writeFileSync(envPath, tools.env);
  const script = (name: string, body: string) => {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}`);
    fs.chmodSync(path.join(bin, name), 0o755);
  };
  const engine = path.join(dir, "engine");
  if ((tools.engine ?? "running") === "running") fs.writeFileSync(engine, "on");
  const kiriBody =
    `if [ "$1" = "engine" ] && [ "$2" = "status" ]; then [ -f ${engine} ]; exit $?; fi\n` +
    `printf 'args=%s\\n' "$*" >> ${kiriLog}\n` +
    `printf 'port=%s\\n' "\${COLLECTOR_HOST_PORT:-}" >> ${kiriLog}\n` +
    `printf 'card_store_key=%s\\n' "\${CARD_STORE_KEY:-}" >> ${kiriLog}\n` +
    `printf 'card_store_keys=%s\\n' "\${CARD_STORE_KEYS:-}" >> ${kiriLog}\n` +
    `printf 'commit=%s\\n' "\${COLLECTOR_COMMIT:-}" >> ${kiriLog}\n`;
  const startsEngine = tools.engine === "never" ? "" : `[ "$1" = "-a" ] && [ "$2" = "Kiri" ] && : > ${engine}\n`;
  const cannedSites = (tools.sites ?? []).map((url) => `printf '%s\\n' '${url}'\n`).join("");
  const cannedRepos = (tools.projects ?? ["octo-user/one", "octo-user/two"])
    .map((repo) => `printf '%s\\n' '${repo}'\n`)
    .join("");
  script(
    "bun",
    `printf '%s\\n' "$*" >> ${bunLog}
if [ "$1" = "scripts/launchd.ts" ]; then
  shift
  exec ${BUN} scripts/launchd.ts "$@"
fi
case "$1" in
  */scripts/sites.ts)
    printf '%s\\n' "$*" >> ${sitesLog}
    ${cannedSites}exit 0
    ;;
  *scripts/projects.ts | *scripts/vendors.ts)
    exec ${BUN} "$@"
    ;;
esac
if [ "$1" = "-e" ]; then
  exec ${BUN} "$@"
fi
case "$1" in
  */scripts/pick.ts) exec ${BUN} "$@" ;;
esac
exit 0
`,
  );
  script("launchctl", `printf '%s\\n' "$*" >> ${launchctlLog}\n`);
  const cronLines = Array.from(
    { length: tools.scheduled?.cron ?? 0 },
    (_, i) => `printf '0 ${i} * * * /bin/true\\n'\n`,
  );
  script("crontab", `[ "$1" = "-l" ] || exit 1\n${cronLines.join("")}exit 0\n`);
  script("open", `printf '%s\\n' "$*" >> ${openLog}\n${startsEngine}`);
  script("sleep", "exit 0\n");
  script("uname", "printf 'Darwin\\n'\n");
  if (tools.account !== undefined) script("id", `[ "$1" = "-F" ] || exit 1\nprintf '%s\\n' '${tools.account}'\n`);
  script("xcode-select", tools.xcodeEats ? "cat > /dev/null\nexit 0\n" : "exit 0\n");
  const sshLog = path.join(logs, "ssh.txt");
  if (tools.ssh) {
    const sshDir = path.join(home, ".ssh");
    fs.mkdirSync(sshDir, { recursive: true });
    fs.writeFileSync(path.join(sshDir, "config"), tools.ssh.config);
    const answers = tools.ssh.answers.map((host) => `${host}) exit 0 ;;`).join("\n    ");
    script(
      "ssh",
      `printf '%s\\n' "$*" >> ${sshLog}\ncase " $* " in *" -n "*) ;; *) cat > /dev/null ;; esac\nfor a in "$@"; do\n  case "$a" in\n    ${answers}\n  esac\ndone\nexit 255\n`,
    );
  }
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
if [ "$1" = "repo" ] && [ "$2" = "list" ]; then
  printf '%s\\n' "$*" | grep -q -- "--no-archived" || exit 1
  ${cannedRepos}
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
  if (tools.hang) script(tools.hang, "printf 'waiting for an answer\\n' >&2\nexec /bin/sleep 30\n");
  const aiFound = new Set(tools.ai?.found ?? []);
  if (tools.ai) {
    fs.mkdirSync(hermesHome, { recursive: true });
    const keys: string[] = [];
    if (aiFound.has("minimax")) keys.push("MINIMAX_API_KEY=test-minimax-key");
    if (aiFound.has("kimi-coding")) keys.push("KIMI_API_KEY=test-kimi-key");
    if (keys.length) fs.writeFileSync(path.join(hermesHome, ".env"), `${keys.join("\n")}\n`);
    const providers: Record<string, unknown> = {};
    if (aiFound.has("nous")) providers.nous = { tokens: { access_token: "test-nous-token" } };
    if (aiFound.has("xai-oauth")) providers["xai-oauth"] = { tokens: { access_token: "test-xai-token" } };
    if (Object.keys(providers).length)
      fs.writeFileSync(path.join(hermesHome, "auth.json"), `${JSON.stringify({ providers })}\n`);
  }
  script("security", aiFound.has("anthropic") ? "exit 0\n" : "exit 1\n");
  const answersAi = tools.ai || args.some((a) => a.startsWith("--ai-usage"));
  const asksMachines = args.length === 0 || tools.ssh || args.some((a) => a.startsWith("--machines"));
  const answersServices = tools.services === true || args.some((a) => a.startsWith("--services"));
  const answersProjects = tools.projects !== undefined || args.some((a) => a.startsWith("--projects"));
  const answersVendors = tools.vendors !== undefined || args.some((a) => a.startsWith("--vendors"));
  const answersPayments = tools.payments !== undefined || args.some((a) => a.startsWith("--payments"));
  const answersName = tools.name === true || args.some((a) => a.startsWith("--name"));
  if (tools.piped) script("git", `[ "$1" = "clone" ] || exit 1\nfor last; do :; done\nln -s ${ROOT} "$last"\n`);
  const command = [
    ...(tools.piped
      ? ["/bin/sh", "-c", 'exec /bin/sh -s -- "$@" < "$0"', path.join(ROOT, "install.sh")]
      : ["/bin/sh", path.join(ROOT, "install.sh")]),
    ...args,
    ...(answersAi ? [] : ["--ai-usage", "none"]),
    ...(asksMachines ? [] : ["--machines", "none"]),
    ...(answersServices ? [] : ["--services", "none"]),
    ...(answersProjects ? [] : ["--projects", "none"]),
    ...(answersVendors ? [] : ["--vendors", "none"]),
    ...(answersPayments ? [] : ["--payments", "none"]),
    ...(answersName ? [] : ["--name", "ada"]),
  ];
  const NO_TERMINAL = "import os, sys\nos.setsid()\nos.execvp(sys.argv[1], sys.argv[1:])";
  const [program, ...argv] = tools.tty
    ? ["python3", "-c", IN_A_TERMINAL, ...command]
    : ["python3", "-c", NO_TERMINAL, ...command];
  const r = spawnSync(program, argv, {
    cwd: ROOT,
    encoding: "utf8",
    input,
    timeout: tools.timeout ?? 20_000,
    killSignal: "SIGKILL",
    env: {
      ...process.env,
      HOME: home,
      COLLECTOR_CONFIG: config,
      COLLECTOR_ENV: envPath,
      PATH: `${bin}:/usr/bin:/bin`,
      ...(tools.menu ? {} : { COLLECTOR_NO_MENU: "1" }),
    },
  });
  if (r.error || r.signal === "SIGKILL")
    throw new Error(
      `install.sh did not finish: status ${r.status}, signal ${r.signal}, error ${r.error?.message ?? "none"}\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`,
    );
  const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
  const cfg = () => (fs.existsSync(config) ? JSON.parse(fs.readFileSync(config, "utf8")) : null);
  return {
    home,
    config,
    envPath,
    raw: () => read(config),
    env: () => read(envPath),
    code: r.status,
    out: `${r.stdout}${r.stderr}`,
    stdout: r.stdout,
    bun: read(bunLog),
    launchctl: read(launchctlLog),
    opened: read(openLog),
    kiri: read(kiriLog),
    brew: read(brewLog),
    gh: read(ghLog),
    ssh: read(sshLog),
    sites: read(sitesLog),
    cfg,
  };
}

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
    const free = (port: number) =>
      spawnSync("python3", [
        "-c",
        "import socket,sys; s=socket.socket(); sys.exit(0 if s.connect_ex(('127.0.0.1', int(sys.argv[1]))) else 1)",
        String(port),
      ]).status === 0;
    let port = 4100;
    while (!free(port)) port++;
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
    expect(w.stdout).toContain("Use the GitHub account gh is signed in to, \x1b[1;33mocto-user\x1b[0m? [Y/n]");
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

const STORE_JS = `const http = require("node:http");
const fs = require("node:fs");
const key = process.argv[2];
const server = http.createServer((request, response) => {
  const ok = request.headers.authorization === "Bearer " + key;
  response.writeHead(ok ? 200 : 401, { "content-type": "application/json" });
  response.end(JSON.stringify(ok ? { cards: [] } : { error: "that key is not this machine's" }));
});
server.listen(0, "127.0.0.1", () => fs.writeFileSync(process.argv[3], String(server.address().port)));
`;

const storeOn = async (key: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-store-"));
  fs.writeFileSync(path.join(dir, "store.js"), STORE_JS);
  const portFile = path.join(dir, "port");
  const child = spawn(process.execPath, [path.join(dir, "store.js"), key, portFile], { stdio: "ignore" });
  for (let tries = 0; tries < 300 && !fs.existsSync(portFile); tries++)
    await new Promise((done) => setTimeout(done, 10));
  const port = Number(fs.readFileSync(portFile, "utf8"));
  return {
    port,
    close: () => {
      child.kill();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
};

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

  it("fails a frameWorld child that never exits at its time limit, with its stdout and stderr in the message", () => {
    const started = Date.now();
    let message = "";
    try {
      frameWorld(["--container", "no", "--start-at-login", "no"], "", undefined, {
        hang: "bun",
        timeout: 1000 * timingException(2, "time limit", "an installer that never exits has to reach the limit"),
      });
    } catch (error) {
      message = (error as Error).message;
    }
    const elapsed = Date.now() - started;
    expect(message).toContain("waiting for an answer");
    expect(message).toContain("stdout:");
    expect(message).toContain("stderr:");
    expect(elapsed).toBeGreaterThanOrEqual(1_900);
    expect(elapsed).toBeLessThan(10_000);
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

describe("install.sh asks about the Hermes cron jobs, profiles and crew (collector#13)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const withHermes = { hermes: { jobs: 12, profiles: 6 }, foreman: true };

  it("says what it found, asks to monitor it, and saves both answers", () => {
    const w = frameWorld(answers, "n\nn\n", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 12 Hermes cron jobs and 6 profiles.");
    expect(w.stdout).toContain("Monitor them, and warn you when a run fails or a job stops running? [Y/n]");
    expect(w.stdout).toContain("Monitor the crew's build and review agents? [Y/n]");
    expect(w.cfg().hermes).toBe("no");
    expect(w.cfg().crew).toBe("no");
    expect(w.stdout).toContain("[ ] Monitor 12 Hermes cron jobs and 6 profiles: no");
    expect(w.stdout).toContain("[ ] Monitor the crew's build and review agents: no");
  });

  it("answers yes with an empty reply, and the summary ticks both", () => {
    const w = frameWorld(answers, "\n\n", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.cfg().hermes).toBe("yes");
    expect(w.cfg().crew).toBe("yes");
    expect(w.stdout).toContain("[x] Monitor 12 Hermes cron jobs and 6 profiles: yes");
    expect(w.stdout).toContain("[x] Monitor the crew's build and review agents: yes");
  });

  it("with --hermes and --crew: answers both with no prompt", () => {
    const w = frameWorld([...answers, "--hermes", "no", "--crew", "no"], "", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("[Y/n]");
    expect(w.cfg().hermes).toBe("no");
    expect(w.cfg().crew).toBe("no");
  });

  it("keeps the answers with the other keys of an existing config", () => {
    const w = frameWorld(
      [...answers, "--hermes", "yes", "--crew", "yes"],
      "",
      '{"machines":[{"name":"laptop"}]}\n',
      withHermes,
    );
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({
      machines: [{ name: "laptop" }],
      container: "no",
      start_at_login: "no",
      github: "no",
      hermes: "yes",
      crew: "yes",
      foreman_dir: "~/.hermes/foreman",
      ...localCards,
    });
  });

  it("on a machine with no Hermes: no question, and no key, even with a flag", () => {
    const w = frameWorld([...answers, "--hermes", "yes", "--crew", "yes"]);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Hermes cron job");
    expect(w.stdout).not.toContain("the crew's build and review agents");
    expect(w.cfg().hermes).toBeUndefined();
    expect(w.cfg().crew).toBeUndefined();
  });

  it("asks about the crew only when a foreman folder exists", () => {
    const w = frameWorld(answers, "n\n", undefined, { hermes: { jobs: 2, profiles: 1 } });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 2 Hermes cron jobs and 1 profile.");
    expect(w.stdout).not.toContain("the crew's build and review agents");
    expect(w.cfg().hermes).toBe("no");
    expect(w.cfg().crew).toBeUndefined();
  });

  const PYTHON = spawnSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim();
  const crewOf = (home: string, cfg: Record<string, unknown>) => {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), "collector-collect-bin-"));
    fs.symlinkSync(PYTHON, path.join(bin, "python3"));
    const remote = { foreman_dir: cfg.foreman_dir, hermes: cfg.hermes, crew: cfg.crew };
    const run = spawnSync(PYTHON, [path.join(process.cwd(), "collect.py"), JSON.stringify(remote)], {
      encoding: "utf8",
      env: { PATH: bin, HOME: home, NODE_ENV: "test" },
    });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    return JSON.parse(run.stdout).crew;
  };

  it("a crew yes with no foreman_dir in the config: saves ~/.hermes/foreman, and collect.py reads the crew", () => {
    const w = frameWorld(answers, "\n\n", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.cfg().crew).toBe("yes");
    expect(w.cfg().foreman_dir).toBe("~/.hermes/foreman");
    expect(crewOf(w.home, w.cfg())).not.toBeNull();
  });

  it("a crew no: collect.py shows no crew", () => {
    const w = frameWorld(answers, "\nn\n", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.cfg().crew).toBe("no");
    expect(crewOf(w.home, w.cfg())).toBeNull();
  });

  it("asks about the foreman_dir the config names, not ~/.hermes/foreman, and keeps it on a yes", () => {
    const w = frameWorld(answers, "\n\n", '{"foreman_dir":"~/elsewhere/foreman"}\n', {
      hermes: { jobs: 2, profiles: 1 },
      foreman: "elsewhere/foreman",
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Monitor the crew's build and review agents? [Y/n]");
    expect(w.cfg().crew).toBe("yes");
    expect(w.cfg().foreman_dir).toBe("~/elsewhere/foreman");
    expect(crewOf(w.home, w.cfg())).not.toBeNull();
  });

  it("a foreman_dir the config names that does not exist: no question, and collect.py shows no crew", () => {
    const w = frameWorld(answers, "\n", '{"foreman_dir":"~/elsewhere/foreman"}\n', withHermes);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("the crew's build and review agents");
    expect(w.cfg().crew).toBeUndefined();
    expect(crewOf(w.home, w.cfg())).toBeNull();
  });

  it("refuses a --hermes or --crew value it does not know, with the help, and changes nothing", () => {
    for (const [flag, value] of [
      ["--hermes", "maybe"],
      ["--crew", "maybe"],
    ]) {
      const w = frameWorld(["--container", "no", flag, value], "", undefined, withHermes);
      expect(w.code).not.toBe(0);
      expect(w.out).toContain("Options:");
      expect(w.out).toContain(`${flag} needs yes or no`);
      expect(w.cfg()).toBeNull();
    }
  });
});

describe("install.sh asks about the user's own scheduled jobs (collector#14)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const withJobs = { scheduled: { launchd: 2, cron: 3 } };

  it("says what it found, asks to monitor it, and saves a no", () => {
    const w = frameWorld(answers, "n\n", undefined, withJobs);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 2 launchd jobs and 3 crontab lines of your own, not Apple's.");
    expect(w.stdout).toContain("Monitor them, and warn you when a run fails? [Y/n]");
    expect(w.cfg().scheduled).toBe("no");
    expect(w.stdout).toContain("[ ] Monitor 2 launchd jobs and 3 crontab lines of your own: no");
  });

  it("names one launchd job and one crontab line in the singular, and a yes is the empty reply", () => {
    const w = frameWorld(answers, "\n", undefined, { scheduled: { launchd: 1, cron: 1 } });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 1 launchd job and 1 crontab line of your own, not Apple's.");
    expect(w.cfg().scheduled).toBe("yes");
    expect(w.stdout).toContain("[x] Monitor 1 launchd job and 1 crontab line of your own: yes");
  });

  it("names only the crontab lines when the user's own launchd folder holds none", () => {
    const w = frameWorld(answers, "n\n", undefined, { scheduled: { launchd: 0, cron: 2 } });
    expect(w.stdout).toContain("Collector found 2 crontab lines of your own, not Apple's.");
    expect(w.cfg().scheduled).toBe("no");
  });

  it("with --scheduled: answers it with no prompt", () => {
    const w = frameWorld([...answers, "--scheduled", "no"], "", undefined, withJobs);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("[Y/n]");
    expect(w.cfg().scheduled).toBe("no");
  });

  it("on a machine with no scheduled job of its own: no question, and no key", () => {
    const w = frameWorld([...answers, "--scheduled", "yes"], "");
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("launchd job");
    expect(w.cfg().scheduled).toBeUndefined();
  });

  it("refuses a --scheduled value it does not know, with the help, and changes nothing", () => {
    const w = frameWorld(["--container", "no", "--scheduled", "maybe"], "", undefined, withJobs);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--scheduled needs yes or no");
    expect(w.cfg()).toBeNull();
  });
});

describe("install.sh asks about the other machines to watch (collector#15)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const SSH_CONFIG =
    "Host dev\n  HostName dev.example.com\n\nHost vps\n  HostName vps.example.com\n\nHost *\n  ServerAliveInterval 30\n";
  const withHosts = { ssh: { config: SSH_CONFIG, answers: ["dev"] } };

  it("under curl | sh, no command the install runs can read the rest of the script from the pipe", () => {
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"],
      "div@vps\n",
      undefined,
      { ssh: { config: "", answers: ["div@vps"] }, piped: true, tty: true, xcodeEats: true },
    );
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Summary:");
  });

  it("under curl | sh, testing a typed host never eats the rest of the script, so the install goes on to the next question", () => {
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"],
      "div@vps\n",
      undefined,
      { ssh: { config: "", answers: ["div@vps"] }, piped: true, tty: true },
    );
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("div@vps answers: Collector watches it.");
    expect(w.stdout).toContain("Summary:");
    expect(w.cfg().machines).toEqual([{ name: "this machine" }, { name: "div@vps", ssh: "div@vps" }]);
  });

  it("never offers a code host (github.com, gitlab.com, bitbucket.org) as a machine to watch", () => {
    const config =
      "Host *\n  AddKeysToAgent yes\n\nHost github.com\n  IdentityFile ~/.ssh/id_ed25519\n\nHost gitlab.com bitbucket.org\n\nHost dev\n  HostName dev.example.com\n";
    const w = frameWorld(answers, "\n", undefined, { ssh: { config, answers: [] } });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 1 host in ~/.ssh/config:\n  1. dev\n");
    expect(w.stdout).not.toContain("github.com");
    expect(w.stdout).not.toContain("gitlab.com");
  });

  it("with only a code host in ~/.ssh/config, says it found no host, and asks for one to type", () => {
    const w = frameWorld(answers, "\n", undefined, {
      ssh: { config: "Host github.com\n  IdentityFile ~/.ssh/k\n", answers: [] },
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found no host in ~/.ssh/config.");
  });

  it("lists the hosts in ~/.ssh/config, tests each, and saves only the one that answers", () => {
    const w = frameWorld(answers, "1,2\n", undefined, withHosts);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 2 hosts in ~/.ssh/config:\n  1. dev\n  2. vps\n");
    expect(w.stdout).toContain(
      "Do you have a VPS, a server or another computer you want Collector to watch? Type the numbers or host names to watch, separated by commas, or press Enter for none:",
    );
    expect(w.ssh).toContain("dev python3");
    expect(w.cfg().machines).toEqual([{ name: "this machine" }, { name: "dev", ssh: "dev" }]);
    expect(w.stdout).toContain("[x] Watch other machines: dev (vps did not answer)");
  });

  it("names one host in the singular, and a typed name answers the question too", () => {
    const w = frameWorld(answers, "solo\n", undefined, {
      ssh: { config: "Host solo\n  HostName solo.example.com\n", answers: ["solo"] },
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 1 host in ~/.ssh/config:\n  1. solo\n");
    expect(w.cfg().machines).toEqual([{ name: "this machine" }, { name: "solo", ssh: "solo" }]);
    expect(w.stdout).toContain("[x] Watch other machines: solo");
  });

  it("with --machines: answers it with no prompt, and saves each host that answers", () => {
    const w = frameWorld([...answers, "--machines", "dev,vps"], "", undefined, withHosts);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Do you have a VPS");
    expect(w.cfg().machines).toEqual([{ name: "this machine" }, { name: "dev", ssh: "dev" }]);
    expect(w.stdout).toContain("[x] Watch other machines: dev (vps did not answer)");
  });

  it("with --machines none: tests no host, and the summary says no", () => {
    const w = frameWorld([...answers, "--machines", "none"], "", undefined, withHosts);
    expect(w.code).toBe(0);
    expect(w.cfg().machines).toBeUndefined();
    expect(w.ssh).toBe("");
    expect(w.stdout).toContain("[ ] Watch other machines: no");
  });

  it("keeps this machine's name and a remote entry it never offered, and drops an offered host not picked", () => {
    const existing = `${JSON.stringify({
      machines: [{ name: "laptop" }, { name: "VPS", ssh: "div@203.0.113.5" }, { name: "Old vps", ssh: "vps" }],
      watch: [{ machine: "VPS", label: "backup" }],
    })}\n`;
    const w = frameWorld([...answers, "--machines", "dev"], "", existing, withHosts);
    expect(w.cfg().machines).toEqual([
      { name: "laptop" },
      { name: "VPS", ssh: "div@203.0.113.5" },
      { name: "dev", ssh: "dev" },
    ]);
    expect(w.cfg().watch).toEqual([{ machine: "VPS", label: "backup" }]);
  });

  it("keeps a remote entry it never offered when the user presses Enter", () => {
    const existing = `${JSON.stringify({ machines: [{ name: "laptop" }, { name: "VPS", ssh: "div@203.0.113.5" }] })}\n`;
    const w = frameWorld(answers, "\n", existing, { ssh: { config: "Host dev\n", answers: ["dev"] } });
    expect(w.code).toBe(0);
    expect(w.cfg().machines).toEqual([{ name: "laptop" }, { name: "VPS", ssh: "div@203.0.113.5" }]);
  });

  it("menu item 8 replaces the answer: 1,2 then 8 and 1 saves only dev", () => {
    const w = frameWorld([], "n\nn\n\n1,2\n8\n1\n\n", undefined, {
      ssh: { config: SSH_CONFIG, answers: ["dev", "vps"] },
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("[x] Watch other machines: dev and vps");
    expect(w.cfg().machines).toEqual([{ name: "this machine" }, { name: "dev", ssh: "dev" }]);
  });

  it("menu item 8 tests again a host that did not answer the first time", () => {
    const w = frameWorld([], "n\nn\n\n2\n8\n2\n\n", undefined, withHosts);
    expect(w.code).toBe(0);
    expect(w.ssh.match(/ vps python3/g)).toHaveLength(2);
  });

  it("saves a config Collector keeps, whose machines the dashboard reads", () => {
    const w = frameWorld([...answers, "--machines", "dev"], "", undefined, withHosts);
    expect(badConfigValues(w.cfg())).toEqual([]);
    expect(machinesOf(w.cfg())).toEqual([{ name: "this machine" }, { name: "dev", ssh: "dev" }]);
  });

  it("says a typed line that is not a host name is not one, and tests no host", () => {
    const w = frameWorld(answers, "dev;rm -rf\n", undefined, withHosts);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("dev;rm is not a host name");
    expect(w.cfg().machines).toBeUndefined();
    expect(w.ssh).toBe("");
  });

  it("on a machine with no host in ~/.ssh/config: still asks, and tests and saves a typed host", () => {
    const w = frameWorld(answers, "div@vps.example.com\n", undefined, {
      ssh: { config: "", answers: ["div@vps.example.com"] },
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found no host in ~/.ssh/config.");
    expect(w.stdout).toContain(
      "Do you have a VPS, a server or another computer you want Collector to watch? Type the hosts to watch (for example div@vps.example.com), separated by commas, or press Enter for none:",
    );
    expect(w.ssh).toContain("div@vps.example.com python3");
    expect(w.cfg().machines).toEqual([
      { name: "this machine" },
      { name: "div@vps.example.com", ssh: "div@vps.example.com" },
    ]);
  });

  it("on a machine with no host in ~/.ssh/config: Enter watches this machine alone", () => {
    const w = frameWorld(answers, "\n", undefined, { ssh: { config: "", answers: [] } });
    expect(w.code).toBe(0);
    expect(w.ssh).toBe("");
    expect(w.cfg().machines).toBeUndefined();
  });

  it("refuses a --machines value it does not know, with the flag named, and changes nothing", () => {
    const w = frameWorld(["--container", "no", "--machines", "-oProxyCommand=x"], "", undefined, withHosts);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--machines needs");
    expect(w.cfg()).toBeNull();
    expect(w.ssh).toBe("");
  });
});

describe("install.sh asks about the AI providers it can read (collector#16)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const claudeAndMinimax = { ai: { found: ["anthropic", "minimax"] } };
  const everyProvider = { ai: { found: ["anthropic", "nous", "minimax", "kimi-coding", "xai-oauth"] } };

  it("lists every provider Collector can read, ticks the ones it found, and saves the ticked ones", () => {
    const w = frameWorld(answers, "\n", undefined, claudeAndMinimax);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(
      "Show usage from your AI providers? Collector reads these, and warns you before a limit:",
    );
    expect(w.stdout).toContain(
      "  1. [x] Claude subscription: Collector reads the Claude Code login in the macOS Keychain",
    );
    expect(w.stdout).toContain(
      "  2. [ ] Nous: Collector reads the Nous portal credits with the Hermes login in ~/.hermes",
    );
    expect(w.stdout).toContain(
      "  3. [x] MiniMax: Collector reads the MiniMax coding plan with MINIMAX_API_KEY in ~/.hermes/.env",
    );
    expect(w.stdout).toContain("  4. [ ] Kimi: Collector reads the Kimi coding plan with KIMI_API_KEY");
    expect(w.stdout).toContain("  5. [ ] Grok: Collector reads the Grok login in ~/.hermes/auth.json");
    expect(w.stdout).toContain("Type the numbers to change, or press Enter for the ticked ones:");
    expect(w.cfg().aiProviders).toEqual(["anthropic", "minimax"]);
    expect(w.stdout).toContain("9. [x] Show usage from your AI providers: Claude subscription, MiniMax");
  });

  it("answers with no prompt from --ai-usage, and saves the providers it names", () => {
    const w = frameWorld([...answers, "--ai-usage", "nous,kimi-coding"], "", undefined, claudeAndMinimax);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Show usage from your AI providers?");
    expect(w.cfg().aiProviders).toEqual(["nous", "kimi-coding"]);
  });

  it("with --ai-usage none: shows none, and the summary says no", () => {
    const w = frameWorld([...answers, "--ai-usage", "none"], "", undefined, everyProvider);
    expect(w.code).toBe(0);
    expect(w.cfg().aiProviders).toBeUndefined();
    expect(w.stdout).toContain("[ ] Show usage from your AI providers: no");
  });

  it("in a terminal, asks where the cards live with a vertical menu: the down arrow and Enter pick GitHub issues", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "yes"], "\x1b[B\r", undefined, {
      gh: "signed-in",
      login: "octo-user",
      tty: true,
      menu: true,
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Where do your cards live?");
    expect(w.stdout).not.toContain("Cards live in 1)");
    expect(w.cfg().cards).toBe("github");
  });

  it("in a terminal, shows the providers as a vertical menu: Space takes a tick off, Enter confirms", () => {
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"],
      " \r",
      undefined,
      { ...claudeAndMinimax, tty: true, menu: true },
    );
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Space to tick");
    expect(w.stdout).not.toContain("Type the numbers to change");
    expect(w.cfg().aiProviders).toEqual(["minimax"]);
  });

  it("a typed number toggles a provider off, and the summary follows", () => {
    const w = frameWorld(answers, "1\n", undefined, claudeAndMinimax);
    expect(w.code).toBe(0);
    expect(w.cfg().aiProviders).toEqual(["minimax"]);
    expect(w.stdout).toContain("9. [x] Show usage from your AI providers: MiniMax");
  });

  it("keeps a provider Collector cannot read, and replaces the ones it offers", () => {
    const existing = `${JSON.stringify({ aiProviders: ["openai", "minimax"] })}\n`;
    const w = frameWorld(answers, "\n", existing, everyProvider);
    expect(w.code).toBe(0);
    expect(w.cfg().aiProviders).toEqual(["minimax", "openai"]);
  });

  it("offers exactly the providers Collector has a reader for", () => {
    const w = frameWorld(answers, "\n", undefined, everyProvider);
    expect(w.code).toBe(0);
    expect([...(w.cfg().aiProviders ?? [])].sort()).toEqual([...readableProviders()].sort());
  });

  it("saves a config Collector keeps", () => {
    const w = frameWorld(answers, "\n", undefined, everyProvider);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("refuses a provider Collector cannot read, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--ai-usage", "openai"], "", undefined, everyProvider);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--ai-usage names a provider Collector cannot read: openai");
    expect(w.cfg()).toBeNull();
  });

  it("on a machine with no provider at all: asks, ticks none, and saves no key", () => {
    const w = frameWorld(answers, "\n", undefined, { ai: { found: [] } });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  1. [ ] Claude subscription:");
    expect(w.cfg().aiProviders).toBeUndefined();
    expect(w.stdout).toContain("[ ] Show usage from your AI providers: no");
  });
});

describe("install.sh asks about the other paid services (collector#17)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const inEnv = { env: "X_BEARER_TOKEN=test-x-token\nJOG_TOKEN=test-jog-token\n" };

  it("lists the six services, ticks the ones whose key is in .env, and asks for no key it already has", () => {
    const w = frameWorld(answers, "\n", undefined, { ...inEnv, services: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(
      "Show other services you pay for? Collector reads each one from a key in .env, and warns you as it does today:",
    );
    expect(w.stdout).toContain("  1. [x] X API: Collector reads the X API's credit balance");
    expect(w.stdout).toContain("  2. [ ] Vercel: Collector reads your Vercel domains' auto-renew with VERCEL_TOKEN");
    expect(w.stdout).toContain("  3. [ ] Cloudflare: Collector reads your Cloudflare domains' auto-renew");
    expect(w.stdout).toContain("  4. [x] Jog: Collector reads this month's Jog runner minutes with JOG_TOKEN");
    expect(w.stdout).toContain(
      "  5. [ ] YouTube: Collector charts your channel's views and subscribers with the Google token on the machine that holds it",
    );
    expect(w.stdout).toContain("  6. [ ] Analytics: Collector reads your sites' visitors and pageviews");
    expect(w.stdout).not.toContain("Paste the X API app's bearer token");
    expect(w.stdout).toContain("Show other services you pay for: X API, Jog");
  });

  it("writes a typed key to .env, never to config.json, and the summary names the service", () => {
    const w = frameWorld(answers, "1\ntest-x-bearer\n", undefined, { services: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Paste the X API app's bearer token");
    expect(w.env()).toContain("X_BEARER_TOKEN=test-x-bearer");
    expect(w.raw()).not.toContain("test-x-bearer");
    expect(w.stdout).toContain("[x] Show other services you pay for: X API");
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("takes Enter at a key prompt as a skip, writes nothing, and says what stays empty", () => {
    const w = frameWorld(answers, "3\n\n", undefined, { services: true });
    expect(w.code).toBe(0);
    expect(w.env()).not.toContain("CLOUDFLARE_REGISTRAR_TOKEN=");
    expect(w.stdout).toContain("[x] Show other services you pay for: Cloudflare");
    expect(w.stdout).toContain("Collector shows nothing for Cloudflare until CLOUDFLARE_REGISTRAR_TOKEN is in ");
  });

  it("answers with no prompt from --services, and takes no key from a flag", () => {
    const w = frameWorld([...answers, "--services", "x,vercel"], "", undefined, inEnv);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Show other services you pay for? Collector reads each one");
    expect(w.stdout).not.toContain("Paste a Vercel access token");
    expect(w.stdout).toContain("[x] Show other services you pay for: X API, Vercel");
    expect(w.stdout).toContain("Collector shows nothing for Vercel until VERCEL_TOKEN is in ");
  });

  it("with --services none: ticks none, saves nothing, and the summary says no", () => {
    const w = frameWorld([...answers, "--services", "none"], "", undefined, inEnv);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("[ ] Show other services you pay for: no");
    expect(w.cfg().youtube).toBeUndefined();
    expect(w.env()).not.toContain("VERCEL_TOKEN=");
  });

  it("asks for a YouTube channel ID and saves it in config.json, with no key", () => {
    const channel = "UC1234567890abcdefghijkl";
    const w = frameWorld(answers, "5\nnot-a-channel\nUC1234567890abcdefghijkl\n", undefined, { services: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("a YouTube channel ID is 24 characters and starts with UC");
    expect(w.cfg().youtube).toEqual({ machine: "this machine", channel });
    expect(w.env()).not.toContain(channel);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("keeps the machine an existing YouTube answer already names", () => {
    const existing = `${JSON.stringify({
      machines: [{ name: "this machine" }, { name: "vps", ssh: "vps" }],
      youtube: { machine: "vps", channel: "UCaaaaaaaaaaaaaaaaaaaaaa" },
    })}\n`;
    const w = frameWorld(answers, "\n", existing, { services: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  5. [x] YouTube:");
    expect(w.stdout).not.toContain("Your YouTube channel's ID");
    expect(w.cfg().youtube).toEqual({ machine: "vps", channel: "UCaaaaaaaaaaaaaaaaaaaaaa" });
  });

  it("refuses a --services value it does not know, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--services", "stripe"], "", undefined, {});
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--services names a service Collector cannot read: stripe");
    expect(w.cfg()).toBeNull();
  });
});

describe("install.sh asks which sites to monitor (collector#18)", () => {
  const answers = [
    "--container",
    "no",
    "--start-at-login",
    "no",
    "--github",
    "no",
    "--cards",
    "local",
    "--ai-usage",
    "none",
    "--machines",
    "none",
  ];
  const hosted = ["--services", "vercel,cloudflare"];
  const found = ["https://app-one.vercel.app", "https://two.example.com", "https://example.com"];
  const keysInEnv = { env: "VERCEL_TOKEN=test-vercel-token\nCLOUDFLARE_REGISTRAR_TOKEN=test-cloudflare-token\n" };
  const world = { ...keysInEnv, sites: found };

  it("suggests the sites it read from Vercel and Cloudflare, ticks them, and saves the picks to config.json", () => {
    const w = frameWorld([...answers, ...hosted], "\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.sites).toContain("--vercel");
    expect(w.sites).toContain("--cloudflare");
    expect(w.stdout).toContain("Collector opens each site once a minute and warns you when one goes down:");
    expect(w.stdout).toContain("  1. [x] https://app-one.vercel.app");
    expect(w.stdout).toContain("  2. [x] https://two.example.com");
    expect(w.stdout).toContain("  3. [x] https://example.com");
    expect(w.stdout).toContain("Monitor your sites: app-one.vercel.app, two.example.com and example.com");
    expect(w.cfg().services).toEqual([
      { name: "app-one.vercel.app", url: "https://app-one.vercel.app" },
      { name: "two.example.com", url: "https://two.example.com" },
      { name: "example.com", url: "https://example.com" },
    ]);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("unticks a suggested site by its number, and adds a site typed at the prompt", () => {
    const w = frameWorld([...answers, ...hosted], "1,shop.example.com\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.cfg().services.map((s: { url: string }) => s.url)).toEqual([
      "https://two.example.com",
      "https://example.com",
      "https://shop.example.com",
    ]);
    expect(w.cfg().services[2]).toEqual({ name: "shop.example.com", url: "https://shop.example.com" });
  });

  it("answers with no prompt from --sites, and writes the sites it names", () => {
    const w = frameWorld([...answers, "--services", "none", "--sites", "https://a.example.com,b.example.com/up"], "");
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector opens each site once a minute");
    expect(w.cfg().services).toEqual([
      { name: "a.example.com", url: "https://a.example.com" },
      { name: "b.example.com", url: "https://b.example.com/up" },
    ]);
  });

  it("with --sites none: watches no site, and the summary says no", () => {
    const w = frameWorld([...answers, "--services", "none", "--sites", "none"], "");
    expect(w.code).toBe(0);
    expect(w.cfg().services).toBeUndefined();
    expect(w.stdout).toContain("[ ] Monitor your sites: no");
  });

  it("with --sites none on a config that holds a site: removes the site, as the answer none at the prompt does", () => {
    const existing = `${JSON.stringify({ services: [{ name: "example.com", url: "https://example.com" }] })}\n`;
    const w = frameWorld([...answers, "--services", "none", "--sites", "none"], "", existing);
    expect(w.code).toBe(0);
    expect(w.cfg().services).toBeUndefined();
    expect(w.stdout).toContain("[ ] Monitor your sites: no");
  });

  it("with --sites on a config that holds sites: watches only the named sites, and keeps a named site's own fields", () => {
    const existing = `${JSON.stringify({
      services: [
        { name: "App one", url: "https://app-one.vercel.app", paid: true, headers: { "x-check": "1" } },
        { name: "api.example.com", url: "https://api.example.com" },
      ],
    })}\n`;
    const w = frameWorld(
      [...answers, "--services", "none", "--sites", "https://app-one.vercel.app,shop.example.com"],
      "",
      existing,
    );
    expect(w.code).toBe(0);
    expect(w.cfg().services).toEqual([
      { name: "App one", url: "https://app-one.vercel.app", paid: true, headers: { "x-check": "1" } },
      { name: "shop.example.com", url: "https://shop.example.com" },
    ]);
  });

  it("keeps a service the user wrote by hand, with its own name and paid flag", () => {
    const existing = `${JSON.stringify({
      services: [
        { name: "App one", url: "https://app-one.vercel.app", paid: true },
        { name: "api.example.com", url: "https://api.example.com" },
      ],
    })}\n`;
    const w = frameWorld([...answers, ...hosted], "\n", existing, { ...keysInEnv, sites: found.slice(0, 2) });
    expect(w.code).toBe(0);
    expect(w.cfg().services).toEqual([
      { name: "App one", url: "https://app-one.vercel.app", paid: true },
      { name: "two.example.com", url: "https://two.example.com" },
      { name: "api.example.com", url: "https://api.example.com" },
    ]);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("asks about no site when Vercel and Cloudflare were not ticked and config.json holds none", () => {
    const w = frameWorld([...answers, "--services", "none"], "\n");
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector opens each site once a minute");
    expect(w.cfg().services).toBeUndefined();
  });

  it("refuses a --sites value that is not a site, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--services", "none", "--sites", "not a site"], "");
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--sites needs");
    expect(w.cfg()).toBeNull();
  });
});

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

describe("install.sh asks which status pages to watch (collector#20)", () => {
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
    "anthropic,nous",
    "--machines",
    "none",
    "--services",
    "vercel,cloudflare",
    "--sites",
    "none",
    "--projects",
    "none",
  ];
  const world = { gh: "signed-in" as const, vendors: true };
  const chosen = [
    { name: "GitHub", url: "https://www.githubstatus.com", attention: true, criticality: "critical" },
    { name: "Claude", url: "https://status.claude.com", attention: true, criticality: "high" },
    { name: "Vercel", url: "https://www.vercel-status.com", attention: true, criticality: "critical" },
    { name: "Cloudflare", url: "https://www.cloudflarestatus.com", attention: true, criticality: "critical" },
  ];

  it("ticks the status page of every service already chosen, and saves them", () => {
    const w = frameWorld(answers, "\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(
      "Collector reads each service's public status page and warns you when it shows an incident:",
    );
    expect(w.stdout).toContain("  1. [x] GitHub (https://www.githubstatus.com)");
    expect(w.stdout).toContain("  2. [x] Claude (https://status.claude.com)");
    expect(w.stdout).toContain("  3. [x] Vercel (https://www.vercel-status.com)");
    expect(w.stdout).toContain("  4. [x] Cloudflare (https://www.cloudflarestatus.com)");
    expect(w.stdout).toContain("Watch your services' status pages: 4 pages");
    expect(w.cfg().vendors).toEqual(chosen);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("warns on an incident at every page it ticks", () => {
    const w = frameWorld(answers, "\n", undefined, world);
    const cfg = w.cfg();
    const rows = (cfg.vendors || []).map((page: { name: string; url: string }) => ({
      name: page.name,
      url: page.url,
      state: "major",
      incidents: [{ name: "API errors", impact: "major", url: page.url }],
    }));
    const found = warnings({
      machines: [],
      github: {},
      cfg,
      services: [],
      domains: [],
      ticketsError: null,
      vendors: rows,
      x: null,
      ai: [],
    } as never);
    expect(found.map((row) => row.text).filter((text) => text.includes(" incident: "))).toEqual([
      "GitHub incident: API errors (major)",
      "Claude incident: API errors (major)",
      "Vercel incident: API errors (major)",
      "Cloudflare incident: API errors (major)",
    ]);
  });

  it("unticks a page by its number, and the summary counts the rest", () => {
    const w = frameWorld(answers, "4\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.cfg().vendors.map((page: { name: string }) => page.name)).toEqual(["GitHub", "Claude", "Vercel"]);
    expect(w.stdout).toContain("Watch your services' status pages: GitHub, Claude and Vercel");
  });

  it("answers with no prompt from --vendors, and writes only the pages it names", () => {
    const w = frameWorld([...answers, "--vendors", "github,cloudflare"], "", undefined, { gh: "signed-in" as const });
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector reads each service's public status page");
    expect(w.cfg().vendors).toEqual([chosen[0], chosen[3]]);
  });

  it("with --vendors none: watches no status page, and the summary says no", () => {
    const w = frameWorld([...answers, "--vendors", "none"], "", undefined, { gh: "signed-in" as const });
    expect(w.code).toBe(0);
    expect(w.cfg().vendors).toBeUndefined();
    expect(w.stdout).toContain("[ ] Watch your services' status pages: no");
  });

  it("keeps a status page the user wrote by hand, with its own feed and criticality", () => {
    const stripe = {
      name: "Stripe",
      url: "https://www.stripe-status.com",
      feed: "https://www.stripe-status.com/current",
      criticality: "high",
    };
    const existing = `${JSON.stringify({ vendors: [stripe] })}\n`;
    const w = frameWorld(answers, "\n", existing, world);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  5. [x] Stripe (https://www.stripe-status.com)");
    expect(w.cfg().vendors).toEqual([...chosen, { ...stripe, attention: true }]);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("ticks the X API page through --services x, its name whole with its space", () => {
    const withX = answers.map((answer) => (answer === "vercel,cloudflare" ? "x" : answer));
    const w = frameWorld(withX, "\n", undefined, { ...world, env: "X_BEARER_TOKEN=test-x-token\n" });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  3. [x] X API (https://docs.x.com/status)");
    expect(w.stdout).toContain("Watch your services' status pages: GitHub, Claude and X API");
    expect(w.cfg().vendors).toEqual([
      chosen[0],
      chosen[1],
      {
        name: "X API",
        url: "https://docs.x.com/status",
        feed: "https://developer.x.com/api/status",
        attention: true,
        criticality: "medium",
      },
    ]);
  });

  it("keeps a hand-written page whose name holds a space, and adds no other entry", () => {
    const google = { name: "Google Cloud", url: "https://status.cloud.google.com", criticality: "high" };
    const existing = `${JSON.stringify({ vendors: [google] })}\n`;
    const w = frameWorld(answers, "\n", existing, world);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  5. [x] Google Cloud (https://status.cloud.google.com)");
    expect(w.cfg().vendors).toEqual([...chosen, { ...google, attention: true }]);
  });

  it("offers each page once on a second install, when config.json already holds it", () => {
    const existing = `${JSON.stringify({ vendors: chosen })}\n`;
    const w = frameWorld(answers, "\n", existing, world);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  4. [x] Cloudflare (https://www.cloudflarestatus.com)");
    expect(w.stdout).not.toContain("  5. [x]");
    expect(w.cfg().vendors).toEqual(chosen);
  });

  it("asks about no status page when no answer chose a service and config.json holds none", () => {
    const noService = answers.map((answer) =>
      answer === "anthropic,nous" ? "none" : answer === "vercel,cloudflare" ? "none" : answer === "yes" ? "no" : answer,
    );
    const w = frameWorld(noService, "", undefined, world);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector reads each service's public status page");
    expect(w.cfg().vendors).toBeUndefined();
  });

  it("refuses a --vendors value Collector does not offer, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--vendors", "stripe"], "", undefined, { gh: "signed-in" as const });
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--vendors names a status page Collector does not offer: stripe");
    expect(w.cfg()).toBeNull();
  });
});

describe("install.sh asks about the money each product takes in (collector#21)", () => {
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
    "--projects",
    "octo-user/example,octo-user/library",
  ];
  const world = { gh: "signed-in" as const, payments: true };
  const money = {
    "octo-user/example": [{ provider: "stripe", key: "EXAMPLE_STRIPE_KEY" }],
    "octo-user/library": [{ provider: "polar", key: "LIBRARY_POLAR_TOKEN" }],
  };

  it("asks whether a product takes payments, asks Stripe or Polar per product, and saves each key in .env", () => {
    const w = frameWorld(answers, "\nstripe\nrk_live_example\npolar\npolar_live_token\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(
      "Collector reads each product's monthly recurring revenue, subscribers and total revenue from its payment provider, and shows them on the Projects page.",
    );
    expect(w.stdout).toContain("Do any of your products take payments? [Y/n]");
    expect(w.stdout).toContain("Which provider does octo-user/example take payments with (stripe, polar, or none)?");
    expect(w.stdout).toContain("as EXAMPLE_STRIPE_KEY");
    expect(w.stdout).toContain("Which provider does octo-user/library take payments with (stripe, polar, or none)?");
    expect(w.stdout).toContain("as LIBRARY_POLAR_TOKEN");
    expect(w.cfg().billing).toEqual(money);
    expect(w.env()).toContain("EXAMPLE_STRIPE_KEY=rk_live_example");
    expect(w.env()).toContain("LIBRARY_POLAR_TOKEN=polar_live_token");
    expect(w.stdout).toContain("Read your products' money: octo-user/example (Stripe) and octo-user/library (Polar)");
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("writes the key to a .env only this account can read", () => {
    const w = frameWorld(answers, "\nstripe\nrk_live_example\nnone\n", undefined, world);
    expect(w.code).toBe(0);
    expect(fs.statSync(w.envPath).mode & 0o777).toBe(0o600);
  });

  it("leaves each product's key in .env under the name its billing entry gives, for the Projects page to read", () => {
    const w = frameWorld(answers, "\nstripe\nrk_live_example\npolar\npolar_live_token\n", undefined, world);
    const env = parseEnv(w.env());
    const entries = Object.entries(w.cfg().billing) as [string, { provider: string; key: string }[]][];
    expect(entries).toHaveLength(2);
    for (const [repo, accounts] of entries) {
      expect(repo).toMatch(/^[\w.-]+\/[\w.-]+$/);
      expect(accounts).toHaveLength(1);
      expect(["stripe", "polar"]).toContain(accounts[0].provider);
      expect(env[accounts[0].key]).toBeTruthy();
    }
  });

  it("takes a product out of the question, and the summary counts only the product that answered", () => {
    const w = frameWorld(answers, "\nstripe\nrk_live_example\nnone\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.cfg().billing).toEqual({ "octo-user/example": [{ provider: "stripe", key: "EXAMPLE_STRIPE_KEY" }] });
    expect(w.stdout).toContain("Read your products' money: octo-user/example (Stripe)");
  });

  it("with a no to the question: writes no billing entry, and names what stays empty", () => {
    const w = frameWorld(answers, "n\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Which provider does");
    expect(w.cfg().billing).toBeUndefined();
    expect(w.stdout).toContain("[ ] Read your products' money: no");
  });

  it("answers with no prompt from --payments, reads each key already in .env, and names the one that is missing", () => {
    const w = frameWorld(
      [...answers, "--payments", "octo-user/example:stripe,octo-user/library:polar"],
      "",
      undefined,
      {
        gh: "signed-in" as const,
        env: "EXAMPLE_STRIPE_KEY=rk_live_example\n",
      },
    );
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Do any of your products take payments?");
    expect(w.stdout).not.toContain("Which provider does");
    expect(w.cfg().billing).toEqual(money);
    expect(w.stdout).toContain("Collector shows no money for octo-user/library until LIBRARY_POLAR_TOKEN is in");
    expect(w.stdout).not.toContain("Collector shows no money for octo-user/example");
  });

  it("with --payments none: writes no billing entry, and the summary says no", () => {
    const w = frameWorld([...answers, "--payments", "none"], "", undefined, { gh: "signed-in" as const });
    expect(w.code).toBe(0);
    expect(w.cfg().billing).toBeUndefined();
    expect(w.stdout).toContain("[ ] Read your products' money: no");
  });

  it("keeps a billing entry for a product the install did not offer, with its own key name", () => {
    const existing = `${JSON.stringify({
      billing: { "octo-user/old": [{ provider: "stripe", key: "OLD_STRIPE_KEY" }] },
    })}\n`;
    const w = frameWorld(
      [...answers, "--projects", "octo-user/example", "--payments", "octo-user/example:stripe"],
      "",
      existing,
      { gh: "signed-in" as const },
    );
    expect(w.code).toBe(0);
    expect(w.cfg().billing).toEqual({
      "octo-user/old": [{ provider: "stripe", key: "OLD_STRIPE_KEY" }],
      "octo-user/example": [{ provider: "stripe", key: "EXAMPLE_STRIPE_KEY" }],
    });
  });

  it("keeps the provider already in config.json when the answer is Enter, and asks for no second key", () => {
    const existing = `${JSON.stringify({
      projects: { "octo-user/example": {}, "octo-user/library": {} },
      billing: { "octo-user/example": [{ provider: "polar", key: "EXAMPLE_POLAR_TOKEN" }] },
    })}\n`;
    const w = frameWorld(answers, "\n\n\n", existing, {
      gh: "signed-in" as const,
      payments: true,
      env: "EXAMPLE_POLAR_TOKEN=polar_live_token\n",
    });
    expect(w.code).toBe(0);
    expect(w.cfg().billing).toEqual({ "octo-user/example": [{ provider: "polar", key: "EXAMPLE_POLAR_TOKEN" }] });
    expect(w.stdout).toContain("Press Enter to keep Polar");
  });

  it("with a no to the question: takes out the billing an earlier install saved, and the summary says no", () => {
    const existing = `${JSON.stringify({
      projects: { "octo-user/example": {}, "octo-user/library": {} },
      billing: { "octo-user/example": [{ provider: "stripe", key: "EXAMPLE_STRIPE_KEY" }] },
    })}\n`;
    const w = frameWorld(answers, "n\n", existing, world);
    expect(w.code).toBe(0);
    expect(w.cfg().billing).toBeUndefined();
    expect(w.stdout).toContain("[ ] Read your products' money: no");
    expect(w.stdout).not.toContain("[x] Read your products' money");
  });

  it("keeps every account of a product with two on Enter, and the summary names both providers", () => {
    const twoAccounts = [
      { provider: "stripe", key: "EXAMPLE_STRIPE_KEY" },
      { provider: "polar", key: "EXAMPLE_POLAR_TOKEN" },
    ];
    const existing = `${JSON.stringify({
      projects: { "octo-user/example": {}, "octo-user/library": {} },
      billing: { "octo-user/example": twoAccounts },
    })}\n`;
    const w = frameWorld(answers, "\n\n\n", existing, {
      ...world,
      env: "EXAMPLE_STRIPE_KEY=rk_live_example\nEXAMPLE_POLAR_TOKEN=polar_live_token\n",
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Press Enter to keep Stripe and Polar");
    expect(w.stdout).not.toContain("Paste ");
    expect(w.cfg().billing).toEqual({ "octo-user/example": twoAccounts });
    expect(w.stdout).toContain("Read your products' money: octo-user/example (Stripe and Polar)");
  });

  it("refuses a --payments value with no provider, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--payments", "octo-user/example"], "", undefined, { gh: "signed-in" as const });
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("--payments");
    expect(w.cfg()).toBeNull();
  });

  it("refuses a --payments product Collector does not track, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--payments", "octo-user/other:stripe"], "", undefined, {
      gh: "signed-in" as const,
    });
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("--payments names a product Collector does not track: octo-user/other");
    expect(w.cfg()).toBeNull();
  });

  it("asks nothing when the install tracks no product", () => {
    const noProject = [...answers.slice(0, -2), "--projects", "none"];
    const w = frameWorld(noProject, "", undefined, { gh: "signed-in" as const, payments: true });
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Do any of your products take payments?");
    expect(w.cfg().billing).toBeUndefined();
  });
});

describe("install.sh asks for the user's first name (collector#22)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const prompt = "Collector shows your name in the Inbox and on every card it moves. Your first name?";

  it("asks for the first name and saves it where the Inbox, the card moves and collect.py read it", () => {
    const w = frameWorld(answers, "ada\n", undefined, { name: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(prompt);
    expect(parseEnv(w.env()).COLLECTOR_OWNER).toBe("ada");
    expect(w.stdout).toContain("Your name: ada");
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("takes the Mac account's first name on Enter", () => {
    const w = frameWorld(answers, "\n", undefined, { account: "Ada Lovelace", name: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(`${prompt} [Ada]`);
    expect(parseEnv(w.env()).COLLECTOR_OWNER).toBe("Ada");
    expect(w.stdout).toContain("Your name: Ada");
  });

  it("keeps the name an earlier install saved when the answer is Enter", () => {
    const w = frameWorld(answers, "\n", undefined, { env: "COLLECTOR_OWNER=grace\n", name: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(`${prompt} [grace]`);
    expect(parseEnv(w.env()).COLLECTOR_OWNER).toBe("grace");
  });

  it("answers with no prompt from --name", () => {
    const w = frameWorld([...answers, "--name", "Ada"], "");
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain(prompt);
    expect(parseEnv(w.env()).COLLECTOR_OWNER).toBe("Ada");
  });

  it("refuses a name that is not one word, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--name", "Ada Lovelace"], "");
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("--name needs a first name");
    expect(w.cfg()).toBeNull();
  });
});
