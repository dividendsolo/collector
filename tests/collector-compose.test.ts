import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const COMPOSE = readFileSync(join(process.cwd(), "compose.yaml"), "utf8");

const serviceBlock = (name: string): string => {
  const lines = COMPOSE.split("\n");
  const start = lines.indexOf(`  ${name}:`);
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.trim() !== "" && !line.startsWith("    "));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n");
};

describe("the collector's compose service (collector#556)", () => {
  const collector = serviceBlock("collector");

  it("is there, and starts with docker compose up rather than behind a profile", () => {
    expect(collector).not.toBe("");
    expect(collector).not.toContain("profiles:");
  });

  it("is named collector, so Kiri answers collector.kiri.local, and publishes 4002 on the loopback", () => {
    expect(collector).toContain("container_name: collector");
    expect(collector).toContain("labels:\n      dev.kiri.domain: collector");
    expect(collector).toContain('"127.0.0.1:${COLLECTOR_HOST_PORT:-4002}:4000"');
    expect(COMPOSE).not.toMatch(/"(0\.0\.0\.0|::):/);
  });

  it("publishes one port, the optional 4002, and never the host's 4000", () => {
    const published = [...collector.matchAll(/^ {6}- "([^"]+:4000)"$/gm)].map((m) => m[1]);
    expect(published).toEqual(["127.0.0.1:${COLLECTOR_HOST_PORT:-4002}:4000"]);
  });

  it("reads its config from the folder it writes and its keys from the checkout compose runs in, and needs no .env to start", () => {
    expect(collector).toContain("COLLECTOR_STATE_DIR: ${COLLECTOR_STATE_DIR:-${HOME}/.collector}");
    expect(collector).toContain("COLLECTOR_CONFIG: ${COLLECTOR_CONFIG:-${HOME}/.collector/config.json}");
    expect(collector).toContain("COLLECTOR_ENV: ${COLLECTOR_ENV:-/run/collector-checkout/.env}");
    expect(collector).toContain("- .:/run/collector-checkout:ro");
    expect(COMPOSE).not.toContain("configs:");
  });

  it("reads this machine over ssh to the host, so launchd, crontab, sessions and containers are the host's", () => {
    expect(collector).toContain("COLLECTOR_LOCAL_SSH: ${COLLECTOR_LOCAL_SSH:-${USER}@host.docker.internal}");
    expect(collector).toContain('extra_hosts:\n      - "host.docker.internal:host-gateway"');
  });

  it("answers its Kiri name as this machine's own address, since Kiri's router serves loopback clients only", () => {
    expect(collector).toContain("COLLECTOR_LOCAL_NAMES: collector.kiri.local");
  });

  it("resolves a short tailnet name like buildbox through the host's search domain", () => {
    expect(collector).toContain("dns_opt:\n      - ndots:1");
  });

  it("takes the tailnet search domain from COLLECTOR_DNS_SEARCH, since a VM engine like Kiri drops the host's", () => {
    expect(collector).toContain("dns_search:\n      - ${COLLECTOR_DNS_SEARCH:-.}");
  });

  it("pins the card store's host in /etc/hosts, which no resolver the VPN moves can answer over (collector#599)", () => {
    expect(collector).toContain(
      'extra_hosts:\n      - "host.docker.internal:host-gateway"\n      - "${COLLECTOR_STORE_HOSTS:-',
    );
    expect(collector).toMatch(/\$\{COLLECTOR_STORE_HOSTS:-collector\.invalid:127\.0\.0\.1\}/);
  });

  it("mounts what it reads read-only, and not the Docker socket", () => {
    const mounts = collector.split("\n").filter((line) => /^ {6}- \$\{HOME\}|\/etc\/localtime/.test(line));
    expect(mounts.length).toBeGreaterThanOrEqual(8);
    for (const mount of mounts) expect(mount.endsWith(":ro")).toBe(true);
    expect(collector).not.toContain("docker.sock");
  });

  it("starts on a machine whose .env has no store keys, since compose reads every service's variables", () => {
    expect(COMPOSE).not.toMatch(/\$\{[A-Z_]+:\?/);
  });

  it("signs in with the host's ssh agent, since a Mac key has a passphrase only the keychain holds", () => {
    expect(collector).toContain("SSH_AUTH_SOCK: /run/ssh-agent.sock");
    expect(collector).toContain("- ${SSH_AUTH_SOCK:-/dev/null}:/run/ssh-agent.sock:ro");
  });

  it("mounts the DataFast token the Projects traffic reads", () => {
    expect(collector).toContain("- ${HOME}/.config/datafast:${HOME}/.config/datafast:ro");
  });

  it("mounts the theme's wallpaper state and the wallpaper folder, so the page and the phone read the picture the Mac shows", () => {
    expect(collector).toContain("- ${HOME}/.local/state/omarchy:${HOME}/.local/state/omarchy:ro");
    expect(collector).toContain("- ${HOME}/Pictures/Wallpapers:${HOME}/Pictures/Wallpapers:ro");
  });

  it("comes back by itself after a reboot", () => {
    expect(collector).toContain("restart: unless-stopped");
  });
});
