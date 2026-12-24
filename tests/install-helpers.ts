import { type SpawnSyncOptionsWithStringEncoding, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect } from "vitest";

export const ROOT = process.cwd();
export const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");
export const INSTALL = read("install.sh");
export const README = read("README.md");
export const section = (name: string) => README.split(`## ${name}`)[1].split("\n## ")[0];

export const ONE_COMMAND = "curl -fsSL https://raw.githubusercontent.com/dividendsolo/collector/main/install.sh | sh";
export const ours = () => /\.ts\.net|\/Users\/|\/home\/\w+|tail\d{4,}/i;
export const CARD_STORE_URL = /^http:\/\/(127\.0\.0\.1|store):4\d{3}$/;
export const localCards = {
  cards: "local",
  store: { url: expect.stringMatching(CARD_STORE_URL), key: "CARD_STORE_KEY" },
};
const free = (port: number) =>
  spawnSync("python3", [
    "-S",
    "-c",
    "import socket,sys; s=socket.socket(); sys.exit(0 if s.connect_ex(('127.0.0.1', int(sys.argv[1]))) else 1)",
    String(port),
  ]).status === 0;
export const firstFreePort = () => {
  let port = 4100;
  while (!free(port)) port++;
  return port;
};

const onPath = (name: string) => {
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    const file = path.join(dir, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {}
  }
  throw new Error(`no ${name} on PATH`);
};
export const BUN = fs.realpathSync(onPath("bun"));
const PYTHON3 = onPath("python3");

export const NO_TERMINAL = "import os, sys\nos.setsid()\nos.execvp(sys.argv[1], sys.argv[1:])";

export const IN_A_TERMINAL = [
  "import json, os, pty, select, sys",
  "pid, fd = pty.fork()",
  "if pid == 0: os.execvp(sys.argv[1], sys.argv[1:])",
  'steps = json.loads(os.environ.get("TERMINAL_STEPS", "[]"))',
  "seen = b''",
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
  "    seen += data",
  "    if steps and steps[0][0].encode() in seen:",
  "      os.write(fd, steps.pop(0)[1].encode())",
  "      seen = b''",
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

export function frameWorld(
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
    noInput?: boolean;
    menu?: boolean;
    steps?: [string, string][];
    xcodeEats?: boolean;
  } = { kiri: true, brew: true },
) {
  const timed = process.env.COLLECTOR_TEST_TIMING === "1";
  const setupStart = timed ? Date.now() : 0;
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
  *scripts/projects.ts | *scripts/vendors.ts | */scripts/install-save.ts)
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
  script("python3", `exec ${PYTHON3} -S "$@"\n`);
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
  const setupMs = timed ? Date.now() - setupStart : 0;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    COLLECTOR_WAIT_TRIES: "1",
    HOME: home,
    COLLECTOR_CONFIG: config,
    COLLECTOR_ENV: envPath,
    PATH: `${bin}:/usr/bin:/bin`,
    TERMINAL_STEPS: JSON.stringify(tools.steps ?? []),
  };
  if (!tools.menu) env.COLLECTOR_NO_MENU = "1";
  const opts: SpawnSyncOptionsWithStringEncoding = {
    cwd: ROOT,
    encoding: "utf8",
    ...(tools.noInput ? { stdio: ["ignore", "pipe", "pipe"] } : { input }),
    timeout: tools.timeout ?? 120_000,
    killSignal: "SIGKILL",
    env,
  };
  const spawnStart = timed ? Date.now() : 0;
  const r = tools.tty
    ? spawnSync(PYTHON3, ["-S", "-c", IN_A_TERMINAL, ...command], opts)
    : spawnSync(PYTHON3, ["-S", "-c", NO_TERMINAL, ...command], opts);
  if (timed) {
    const spawnMs = Date.now() - spawnStart;
    process.stderr.write(`setup_ms=${setupMs} spawn_ms=${spawnMs} code=${r.status}\n`);
  }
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
    get bun() {
      return read(bunLog);
    },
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

export const storeOn = async (key: string) => {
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
