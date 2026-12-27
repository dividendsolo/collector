#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lastLine, option } from "../lib/rebuild";

const say = (line: string) => console.log(`[launchd] ${line}`);
const warn = (line: string) => console.error(`[launchd] ${line}`);

const argv = process.argv.slice(2);
const here = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const checkout = path.resolve(option(argv, "dir") || here);
const container = argv.includes("--container");
const name = option(argv, "label");
const port = option(argv, "port") || (container ? "4002" : "4000");
const home = process.env.HOME || os.homedir();
const agents = path.join(home, "Library", "LaunchAgents");
const launchctl = (option(argv, "launchctl") || "launchctl").split(" ");
const uid = process.getuid?.() ?? 0;
const LOAD_TIMEOUT_MS = 30_000;

const SERVING = "com.example.collector.plist";
const REBUILD = "com.example.collector-rebuild.plist";
const CONTAINER = "com.example.collector-container.plist";
const RETIRED_LOGIN = "com.example.collector-claude-login.plist";
const STORE = "com.example.collector-store.plist";
const uninstall = argv.includes("--uninstall");
const files = container
  ? [CONTAINER]
  : [
      SERVING,
      ...(argv.includes("--rebuild") || uninstall ? [REBUILD] : []),
      ...(argv.includes("--store") || uninstall ? [STORE] : []),
    ];

const isCheckout = (dir: string, files: string[]) => files.every((f) => fs.existsSync(path.join(dir, f)));
if (!isCheckout(checkout, ["package.json", "collect.py", "install.sh", "launchd", "scripts"])) {
  warn(`${checkout} does not hold Collector: run this from a Collector checkout, or name one with --dir`);
  process.exit(1);
}
if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65_535) {
  warn(`--port needs a port number: ${port} is not one`);
  process.exit(1);
}
if (argv.includes("--claude-login"))
  warn("--claude-login is gone: Collector reads the Claude Code Keychain itself, so there is no job to install");
if (name && !container) {
  warn("--label names the container job's own label: it goes with --container");
  process.exit(1);
}
if (container && (argv.includes("--rebuild") || argv.includes("--store"))) {
  warn("--container installs the container job alone: run it without --rebuild or --store");
  process.exit(1);
}
if (name && !/^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(name)) {
  warn(`--label needs a launchd label such as com.example.collector-container: ${name} is not one`);
  process.exit(1);
}

const portsIn = (text: string, key: string) => new RegExp(`<key>${key}</key><string>\\d+</string>`).test(text);
const labelOf = (text: string) => /<key>Label<\/key><string>([^<]+)<\/string>/.exec(text)?.[1] ?? "";
const xml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const fillValue = (text: string, key: string, filled: string) =>
  text.replace(
    new RegExp(`(<key>${key}</key><string>)[^<]*(</string>)`),
    (_match, before, after) => `${before}${filled}${after}`,
  );
const realOf = (file: string) => {
  try {
    return fs.realpathSync(file);
  } catch {
    return "";
  }
};
const stableBun = () => {
  const running = realOf(process.execPath);
  const onPath = (process.env.PATH || "")
    .split(path.delimiter)
    .filter(Boolean)
    .map((dir) => path.join(dir, "bun"))
    .find((candidate) => fs.existsSync(candidate) && realOf(candidate) === running);
  return onPath || process.execPath;
};
const bun = stableBun();
const homePath = (value: string) => path.resolve(value.startsWith("~") ? path.join(home, value.slice(1)) : value);
const logFile = path.join(home, "Library", "Logs", "Collector", "collector.log");
const configPath = option(argv, "config") || process.env.COLLECTOR_CONFIG || "";
const configEnv = configPath ? homePath(configPath) : "";
const withEnv = (text: string, key: string, value: string) => {
  if (new RegExp(`<key>${key}</key><string>[^<]*</string>`).test(text)) return fillValue(text, key, xml(value));
  return text.replace(
    /(<key>EnvironmentVariables<\/key>\s*<dict>)([\s\S]*?)(<\/dict>)/,
    (_match, head: string, body: string, end: string) =>
      `${head}${body}    <key>${key}</key><string>${xml(value)}</string>\n  ${end}`,
  );
};
const render = (text: string, file: string) => {
  const filled = text
    .replaceAll("/path/to/logs/collector.log", xml(logFile))
    .replaceAll("/tmp/collector.log", xml(logFile))
    .replaceAll("/path/to/.bun/bin/bun", xml(bun))
    .replaceAll("/path/to/collector", xml(checkout));
  const ported = fillValue(fillValue(filled, "COLLECTOR_PORT", port), "COLLECTOR_HOST_PORT", port);
  return file === SERVING && !container && configEnv ? withEnv(ported, "COLLECTOR_CONFIG", configEnv) : ported;
};

const jobs = files.map((file) => {
  const rendered = render(fs.readFileSync(path.join(checkout, "launchd", file), "utf8"), file);
  const text = container && name ? fillValue(rendered, "Label", xml(name)) : rendered;
  const label = labelOf(text);
  if (!label) {
    warn(`launchd/${file} names no label: fix the file`);
    process.exit(1);
  }
  if (text.includes("/path/to/")) {
    warn(`launchd/${file} carries a /path/to path this script does not fill: fix the file`);
    process.exit(1);
  }
  if (!portsIn(text, "COLLECTOR_PORT") && file === SERVING) {
    warn(`launchd/${file} sets no COLLECTOR_PORT: fix the file`);
    process.exit(1);
  }
  if (!portsIn(text, "COLLECTOR_HOST_PORT") && file === CONTAINER) {
    warn(`launchd/${file} sets no COLLECTOR_HOST_PORT: fix the file`);
    process.exit(1);
  }
  const written = container && name ? `${name}.plist` : file;
  return { file, label, text, target: path.join(agents, written) };
});

const launchctlRun = (args: string[]) => {
  const r = spawnSync(launchctl[0], [...launchctl.slice(1), ...args], { encoding: "utf8", timeout: LOAD_TIMEOUT_MS });
  return { ok: r.status === 0, why: lastLine(`${r.stderr || ""}${r.stdout || ""}`) || r.error?.message || "" };
};

const bootout = (label: string) => {
  const r = launchctlRun(["bootout", `gui/${uid}/${label}`]);
  if (!r.ok) say(`${label} is not loaded (${r.why})`);
};

if (argv.includes("--print")) {
  for (const job of jobs) say(`would write ${job.target} and load ${job.label}`);
  for (const job of jobs) console.log(job.text);
  process.exit(0);
}

const retiredLogin = path.join(agents, RETIRED_LOGIN);
if (fs.existsSync(retiredLogin)) {
  bootout(labelOf(fs.readFileSync(retiredLogin, "utf8")));
  fs.rmSync(retiredLogin);
  say(`removed ${retiredLogin}: Collector reads the Claude Code Keychain itself now`);
}

if (argv.includes("--uninstall")) {
  for (const job of jobs) {
    bootout(job.label);
    if (fs.existsSync(job.target)) {
      fs.rmSync(job.target);
      say(`removed ${job.target}`);
    }
  }
  say(
    container
      ? "the container job is gone; the container keeps running as it was"
      : "Collector no longer starts at login; its folder and its build are where they were",
  );
  process.exit(0);
}

fs.mkdirSync(agents, { recursive: true });
fs.mkdirSync(path.dirname(logFile), { recursive: true });
for (const job of jobs) {
  fs.writeFileSync(job.target, job.text);
  say(`wrote ${job.target}`);
}

let failed = false;
for (const job of jobs) {
  bootout(job.label);
  const loaded = launchctlRun(["bootstrap", `gui/${uid}`, job.target]);
  if (!loaded.ok) {
    warn(`could not load ${job.label} (${loaded.why}): the job is at ${job.target}, for launchctl bootstrap`);
    failed = true;
  } else {
    say(`loaded ${job.label}`);
  }
}
if (failed) process.exit(1);

if (!container && files.includes(STORE))
  say("the card store starts at every login: its key, port and database are in the .env and the state folder");
if (container) {
  say(
    `the collector container starts at every login, and is published on 127.0.0.1:${port}; it updates only from the Update button`,
  );
  say(`to stop that: bun scripts/launchd.ts --uninstall --container${name ? ` --label ${name}` : ""}`);
} else {
  say(`Collector is at http://127.0.0.1:${port}, and launchd starts it at every login`);
  say("to stop that: bun scripts/launchd.ts --uninstall");
}
