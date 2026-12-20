import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { lastLine, runGit, short } from "./rebuild";
import { ghCliSync, githubOff } from "./server/gh";
import { STATE_DIR } from "./server/paths";

export const COMMIT_LABEL = "dev.collector.commit";
export const SERVICE = "collector";
export const BUILD_TIMEOUT_MS = 20 * 60_000;
export const READY_TIMEOUT_MS = 60_000;
const SHORT_TIMEOUT_MS = 15_000;

export interface Command {
  ok: boolean;
  out: string;
  stdout: string;
  why: string;
}

export function runCommand(
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number } = {},
): Command {
  const r = spawnSync(command, args, {
    encoding: "utf8",
    timeout: options.timeout ?? SHORT_TIMEOUT_MS,
    killSignal: "SIGKILL",
    cwd: options.cwd,
    env: options.env,
  });
  const stdout = r.stdout || "";
  const out = `${stdout}${r.stderr || ""}`.trim();
  return { ok: r.status === 0, out, stdout: stdout.trim(), why: lastLine(out) || r.error?.message || "" };
}

const labelOf = (out: string) => (out && out !== "<no value>" ? out : "");

export function builtCommit(): string | null {
  const container = runCommand("docker", [
    "inspect",
    "--type",
    "container",
    SERVICE,
    "--format",
    `{{index .Config.Labels "${COMMIT_LABEL}"}}`,
  ]);
  const fromContainer = labelOf(container.out);
  if (fromContainer) return fromContainer;
  const image = runCommand("docker", [
    "image",
    "inspect",
    SERVICE,
    "--format",
    `{{index .Config.Labels "${COMMIT_LABEL}"}}`,
  ]);
  return labelOf(image.out) || null;
}

export interface ContainerPlan {
  build: boolean;
  why: string;
}

export function containerPlan(
  built: string | null,
  main: string,
  { force = false, published = true }: { force?: boolean; published?: boolean } = {},
): ContainerPlan {
  if (force) return { build: true, why: "a rebuild was asked for" };
  if (!built) return { build: true, why: "the running image records no commit" };
  if (built !== main) return { build: true, why: `the container was built from ${short(built)}` };
  if (!published) return { build: true, why: `the container is not published on 127.0.0.1:${hostPort()}` };
  return { build: false, why: `the container was built from ${short(main)}` };
}

export function publishes(port = hostPort()): boolean {
  const r = runCommand("docker", ["port", SERVICE, "4000"]);
  return r.ok && r.stdout.split("\n").some((line) => line.trim() === `127.0.0.1:${port}`);
}

export function ghToken(): string | null {
  const r = ghCliSync(["auth", "token"], { timeout: 15 });
  return r.ok && r.data.trim() ? r.data.trim() : null;
}

export function dnsSuffix(): string | null {
  const r = runCommand("tailscale", ["status", "--json"], { timeout: 10_000 });
  if (!r.ok) return null;
  try {
    const suffix = (JSON.parse(r.out) as { MagicDNSSuffix?: unknown }).MagicDNSSuffix;
    return typeof suffix === "string" && suffix ? suffix : null;
  } catch {
    return null;
  }
}

export function agentSocket(): string | null {
  const seen = [process.env.SSH_AUTH_SOCK, runCommand("launchctl", ["getenv", "SSH_AUTH_SOCK"]).out];
  for (const socket of seen) if (socket && fs.existsSync(socket)) return socket;
  return null;
}

const configPath = () => process.env.COLLECTOR_CONFIG || path.join(STATE_DIR, "config.json");

export function storeHostname(): string | null {
  try {
    const cfg = JSON.parse(fs.readFileSync(configPath(), "utf8")) as { store?: { url?: unknown } };
    const url = cfg?.store?.url;
    if (typeof url !== "string" || !url) return null;
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || host.includes(":") || /^[\d.]+$/.test(host)) return null;
    return host;
  } catch {
    return null;
  }
}

interface TailnetPeer {
  HostName?: unknown;
  DNSName?: unknown;
  TailscaleIPs?: unknown;
}

interface TailnetStatus {
  Self?: TailnetPeer;
  Peer?: Record<string, TailnetPeer>;
}

const peerList = (peer: TailnetStatus["Peer"]): TailnetPeer[] =>
  peer && typeof peer === "object" ? Object.values(peer) : [];

export function tailnetAddresses(): Map<string, string> {
  const found = new Map<string, string>();
  const status = runCommand("tailscale", ["status", "--json"], { timeout: 10_000 });
  if (!status.ok) return found;
  let json: TailnetStatus;
  try {
    json = JSON.parse(status.out);
  } catch {
    return found;
  }
  for (const peer of [json.Self, ...peerList(json.Peer)]) {
    if (!peer) continue;
    const ips = Array.isArray(peer.TailscaleIPs) ? peer.TailscaleIPs : [];
    const address = ips.find((ip): ip is string => typeof ip === "string" && ip !== "" && !ip.includes(":"));
    if (!address) continue;
    const dns = typeof peer.DNSName === "string" ? peer.DNSName.replace(/\.$/, "").split(".")[0] : "";
    for (const name of [peer.HostName, dns])
      if (typeof name === "string" && name) found.set(name.toLowerCase(), address);
  }
  return found;
}

export function storePin(): { hosts: string | null; why: string | null } {
  const host = storeHostname();
  if (!host) return { hosts: null, why: null };
  const address = tailnetAddresses().get(host.toLowerCase());
  if (!address) return { hosts: null, why: `no tailnet address for ${host}` };
  return { hosts: `${host}:${address}`, why: null };
}

export const hostPort = () => process.env.COLLECTOR_HOST_PORT || "4002";

const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function answers(port = hostPort()): boolean {
  const until = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < until) {
    const asked = runCommand("curl", ["-fsS", "-o", "/dev/null", `http://127.0.0.1:${port}/api/version`], {
      timeout: 5_000,
    });
    if (asked.ok) return true;
    pause(2_000);
  }
  return false;
}

export interface StepOptions {
  dir: string;
  main: string;
  check?: boolean;
  force?: boolean;
  say: (line: string) => void;
  warn: (line: string) => void;
}

export function containerStep(o: StepOptions): boolean {
  if (!fs.existsSync(path.join(o.dir, "compose.yaml"))) return true;

  const plan = containerPlan(builtCommit(), o.main, { force: o.force, published: publishes() });
  if (!plan.build) {
    if (o.check) o.say(`container: ${plan.why} and main is at ${short(o.main)}: nothing to do`);
    return true;
  }

  const head = runGit(o.dir, "rev-parse", "HEAD");
  if (!head.ok || head.out !== o.main) {
    o.warn(
      `container: ${o.dir} is at ${short(head.out || "no commit")}, not ${short(o.main)}: the image would not hold main, so the container waits`,
    );
    return false;
  }

  if (!fs.existsSync(path.join(STATE_DIR, "config.json"))) {
    o.warn(
      `container: ${STATE_DIR} holds no config.json yet: the page moves its state there the first time it starts on this code, so the container waits`,
    );
    return false;
  }

  if (o.check) {
    o.say(`container: would rebuild from ${short(o.main)} (${plan.why}) and wait for 127.0.0.1:${hostPort()}`);
    return true;
  }

  const token = githubOff() ? "" : ghToken();
  if (token === null) {
    o.warn("container: gh auth token gave no token, so the Projects page would read no GitHub: nothing was rebuilt");
    return false;
  }
  const socket = agentSocket();
  if (!socket) {
    o.warn("container: no ssh agent socket, so the page would read no machine over ssh: nothing was rebuilt");
    return false;
  }
  const dns = dnsSuffix();
  if (!dns)
    o.warn("container: tailscale gave no MagicDNS suffix, so a bare tailnet name in config.json may not resolve");

  const pin = storePin();
  if (pin.why) o.warn(`container: ${pin.why}, so a VPN that moves this machine's resolvers could hide the card store`);

  o.say(`container: rebuilding from ${short(o.main)} (${plan.why})`);
  const since = Date.now();
  const built = runCommand("docker", ["compose", "up", "-d", "--build", SERVICE], {
    cwd: o.dir,
    timeout: BUILD_TIMEOUT_MS,
    env: {
      ...process.env,
      COLLECTOR_COMMIT: o.main,
      GH_TOKEN: token,
      COLLECTOR_DNS_SEARCH: dns ?? "",
      COLLECTOR_STORE_HOSTS: pin.hosts ?? "",
      SSH_AUTH_SOCK: socket,
    },
  });
  const secs = Math.round((Date.now() - since) / 1_000);
  if (!built.ok) {
    o.warn(`container: docker compose up failed after ${secs} s (${built.why}): the old container keeps serving`);
    return false;
  }

  const serving = builtCommit();
  if (serving !== o.main) {
    o.warn(
      `container: came back recording ${short(serving ?? "no commit")}, not ${short(o.main)}: check the build arg`,
    );
    return false;
  }
  const up = answers();
  if (!up) o.warn(`container: built ${short(o.main)} in ${secs} s but does not answer on 127.0.0.1:${hostPort()}`);
  else o.say(`container: built ${short(o.main)} in ${secs} s and answers on 127.0.0.1:${hostPort()}`);
  return up;
}
