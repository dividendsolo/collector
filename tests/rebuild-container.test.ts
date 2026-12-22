import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { containerPlan } from "@/lib/rebuild-container";

const temp = (name: string) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
const write = (p: string, body: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
};
const script = (p: string, body: string) => {
  write(p, `#!/bin/sh\n${body}\n`);
  fs.chmodSync(p, 0o755);
};
const gitEnv = () => ({ ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" });
const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env: gitEnv() }).trim();

const MAIN = "b".repeat(40);
const OLD = "a".repeat(40);
const PORT = "4999";

interface World {
  dir: string;
  bin: string;
  state: string;
  socket: string;
  log: string;
  curl: string;
  label: string;
  main: string;
}

async function world(
  options: {
    label?: string;
    token?: string | null;
    config?: boolean;
    github?: "no";
    ghWarns?: boolean;
    published?: string;
    store?: string;
    peers?: { name: string; ip: string }[];
  } = {},
): Promise<World> {
  const dir = temp("collector-container-");
  const fakes = path.join(dir, "bin");
  const state = path.join(dir, "state");
  const socket = path.join(dir, "agent.sock");
  const log = path.join(dir, "compose.log");
  const curl = path.join(dir, "curl.log");
  const label = path.join(dir, "label.txt");
  const ports = path.join(dir, "ports.txt");
  fs.mkdirSync(fakes);
  fs.mkdirSync(state);
  fs.writeFileSync(socket, "");
  if (options.config !== false)
    write(
      path.join(state, "config.json"),
      `${JSON.stringify({
        ...(options.store ? { store: { url: options.store, key: "CARD_STORE_KEY" } } : {}),
        ...(options.github ? { github: options.github } : {}),
      })}\n`,
    );
  write(label, options.label ?? "");
  write(ports, options.published ?? `127.0.0.1:${PORT}\n`);
  write(path.join(dir, "compose.yaml"), "services: {}\n");
  fs.writeFileSync(path.join(dir, "notes.md"), "one\n");
  execFileSync("git", ["init", "--quiet", "-b", "main", dir], { env: gitEnv() });
  git(dir, "add", "notes.md");
  git(dir, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-m", "one");
  const main = git(dir, "rev-parse", "HEAD");

  script(
    path.join(fakes, "docker"),
    `case "$1" in
  inspect|image) cat "${label}" ;;
  port) cat "${ports}" ;;
  compose) printf '%s\\n' "$*" >> "${log}"
    printf 'COLLECTOR_COMMIT=%s\\nGH_TOKEN=%s\\nCOLLECTOR_DNS_SEARCH=%s\\nCOLLECTOR_STORE_HOSTS=%s\\nSSH_AUTH_SOCK=%s\\n' "$COLLECTOR_COMMIT" "$GH_TOKEN" "$COLLECTOR_DNS_SEARCH" "$COLLECTOR_STORE_HOSTS" "$SSH_AUTH_SOCK" >> "${log}"
    printf '%s' "$COLLECTOR_COMMIT" > "${label}"
    printf '127.0.0.1:%s\\n' "$COLLECTOR_HOST_PORT" > "${ports}" ;;
  *) exit 1 ;;
esac`,
  );
  const ghSaid = options.token === null ? "exit 1" : `printf '%s\\n' "${options.token ?? "gho_test"}"`;
  const ghWarning = `printf '%s\\n' 'warning: a new release of gh is available' >&2\n`;
  script(path.join(fakes, "gh"), options.ghWarns ? `${ghWarning}${ghSaid}` : ghSaid);
  const peers = (options.peers ?? [{ name: "buildbox", ip: "100.64.0.9" }]).map((p) => ({
    HostName: p.name,
    DNSName: `${p.name}.tail1.ts.net.`,
    TailscaleIPs: [p.ip, "fd7a:115c:a1e0::1"],
    Online: true,
  }));
  const peerMap = Object.fromEntries(peers.map((p, i) => [`nodekey:${i}`, p]));
  script(
    path.join(fakes, "tailscale"),
    `printf '%s\\n' '${JSON.stringify({ MagicDNSSuffix: "tail1.ts.net", Peer: peerMap })}'`,
  );
  script(path.join(fakes, "launchctl"), `printf '%s\\n' "${socket}"`);
  script(path.join(fakes, "curl"), `printf '%s\\n' "$*" >> "${curl}"; exit 0`);

  return { dir, bin: fakes, state, socket, log, curl, label, main };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function step(w: World, main = w.main, extra: { check?: boolean; force?: boolean } = {}) {
  const said: string[] = [];
  const warned: string[] = [];
  vi.resetModules();
  vi.stubEnv("PATH", `${w.bin}:${process.env.PATH}`);
  vi.stubEnv("COLLECTOR_STATE_DIR", w.state);
  vi.stubEnv("COLLECTOR_HOST_PORT", PORT);
  vi.stubEnv("SSH_AUTH_SOCK", "");
  const { containerStep } = await import("@/lib/rebuild-container");
  const ok = containerStep({ dir: w.dir, main, say: (l) => said.push(l), warn: (l) => warned.push(l), ...extra });
  return { ok, said: said.join("\n"), warned: warned.join("\n") };
}

const logged = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");

describe("the container rebuild reads the image's commit and decides (collector#570)", () => {
  it("builds when the image was built from another commit, and passes the host's settings at the up", async () => {
    const w = await world({ label: OLD });
    const r = await step(w);
    expect(r.ok).toBe(true);
    const log = logged(w.log);
    expect(log).toContain("compose up -d --build collector");
    expect(log).toContain(`COLLECTOR_COMMIT=${w.main}`);
    expect(log).toContain("GH_TOKEN=gho_test");
    expect(log).toContain("COLLECTOR_DNS_SEARCH=tail1.ts.net");
    expect(log).toContain(`SSH_AUTH_SOCK=${w.socket}`);
    expect(fs.readFileSync(w.label, "utf8")).toBe(w.main);
    expect(r.said).toContain("rebuilding from");
    expect(logged(w.curl)).toContain(`http://127.0.0.1:${PORT}/api/version`);
  });

  it("pins the card store's tailnet address in /etc/hosts, so no resolver the VPN moves can take it away (collector#599)", async () => {
    const w = await world({ label: OLD, store: "http://buildbox:4100" });
    const r = await step(w);
    expect(r.ok).toBe(true);
    expect(logged(w.log)).toContain("COLLECTOR_STORE_HOSTS=buildbox:100.64.0.9");
  });

  it("names the store's host as the machine without a pin, and still rebuilds (collector#599)", async () => {
    const w = await world({ label: OLD, store: "http://storage.example:4100", peers: [] });
    const r = await step(w);
    expect(r.ok).toBe(true);
    expect(r.warned).toContain("card store");
    expect(logged(w.log)).toContain("compose up -d --build collector");
  });

  it("pins nothing when the store's address is already an address (collector#599)", async () => {
    const w = await world({ label: OLD, store: "http://100.64.0.9:4100" });
    const r = await step(w);
    expect(r.ok).toBe(true);
    expect(r.warned).not.toContain("card store");
    expect(logged(w.log)).toContain("COLLECTOR_STORE_HOSTS=\n");
  });

  it("does nothing when the image already records the commit main is at", async () => {
    const w = await world();
    fs.writeFileSync(w.label, w.main);
    const r = await step(w, w.main);
    expect(r.ok).toBe(true);
    expect(logged(w.log)).toBe("");
    expect(logged(w.curl)).toBe("");
    expect(r.said).toBe("");
  });

  it("brings a current container back on the host port it does not publish yet, and checks it answers there (collector#572)", async () => {
    const w = await world({ published: "127.0.0.1:4002\n" });
    fs.writeFileSync(w.label, w.main);
    const r = await step(w, w.main);
    expect(r.ok).toBe(true);
    const log = logged(w.log);
    expect(log).toContain("compose up -d --build collector");
    expect(log).toContain("GH_TOKEN=gho_test");
    expect(log).toContain(`SSH_AUTH_SOCK=${w.socket}`);
    expect(r.said).toContain(`not published on 127.0.0.1:${PORT}`);
    expect(r.said).toContain(`answers on 127.0.0.1:${PORT}`);
  });

  it("waits while the state folder holds no config.json, so the page moves it first", async () => {
    const w = await world({ label: OLD, config: false });
    const r = await step(w);
    expect(r.ok).toBe(false);
    expect(r.warned).toContain("config.json");
    expect(logged(w.log)).toBe("");
  });

  it("waits while the checkout is not at main, so the image never holds another commit", async () => {
    const w = await world({ label: OLD });
    const r = await step(w, "c".repeat(40));
    expect(r.ok).toBe(false);
    expect(r.warned).toContain("would not hold main");
    expect(logged(w.log)).toBe("");
  });

  it("rebuilds nothing without a GitHub token, because Projects would read no GitHub", async () => {
    const w = await world({ label: OLD, token: null });
    const r = await step(w);
    expect(r.ok).toBe(false);
    expect(r.warned).toContain("GitHub");
    expect(logged(w.log)).toBe("");
  });

  it("rebuilds without a GitHub token when the install answered no to GitHub, though gh is signed in (collector#33)", async () => {
    const w = await world({ label: OLD, github: "no" });
    const r = await step(w);
    expect(r.ok).toBe(true);
    const log = logged(w.log);
    expect(log).toContain("compose up");
    expect(log).toContain("GH_TOKEN=\n");
  });

  it("hands the container the token gh printed, never a warning it printed beside it", async () => {
    const w = await world({ label: OLD, ghWarns: true });
    const r = await step(w);
    expect(r.ok).toBe(true);
    const log = logged(w.log);
    expect(log).toContain("GH_TOKEN=gho_test");
    expect(log).not.toContain("warning");
  });

  it("says what it would do under --check, and builds nothing", async () => {
    const w = await world({ label: OLD });
    const r = await step(w, w.main, { check: true });
    expect(r.ok).toBe(true);
    expect(r.said).toContain("would rebuild");
    expect(logged(w.log)).toBe("");
  });
});

describe("containerPlan", () => {
  it("builds for a different commit or a forced run, and not for the same one", () => {
    expect(containerPlan(MAIN, MAIN).build).toBe(false);
    expect(containerPlan(OLD, MAIN).build).toBe(true);
    expect(containerPlan(null, MAIN).build).toBe(true);
    expect(containerPlan(MAIN, MAIN, { force: true }).build).toBe(true);
  });

  it("brings a current container back when it is not published on the host port (collector#572)", () => {
    expect(containerPlan(MAIN, MAIN, { published: false }).build).toBe(true);
  });
});
