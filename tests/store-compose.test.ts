import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseKeys } from "../store/keys";

const COMPOSE = readFileSync(join(process.cwd(), "compose.yaml"), "utf8");

const serviceBlock = (name: string): string => {
  const lines = COMPOSE.split("\n");
  const start = lines.indexOf(`  ${name}:`);
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.trim() !== "" && !line.startsWith("    "));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n");
};

describe("the store's compose service (collector#427)", () => {
  const store = serviceBlock("store");

  it("is there, behind the store profile", () => {
    expect(store).not.toBe("");
    expect(store).toContain('profiles: ["store"]');
  });

  it("publishes its port on the loopback only, an address every boot already has", () => {
    const published = store.match(/^\s+- "(.*)"$/m)?.[1] ?? "";
    expect(published).toMatch(/^127\.0\.0\.1:\$\{CARD_STORE_HOST_PORT:-4100\}:4100$/);
    expect(COMPOSE).not.toMatch(/^\s+- "0\.0\.0\.0:/m);
  });

  it("hands the keys to the server, which refuses to start without them, and comes back after a reboot", () => {
    expect(store).toContain("CARD_STORE_KEYS: ${CARD_STORE_KEYS:-}");
    expect(() => parseKeys("")).toThrow(/CARD_STORE_KEYS is not set/);
    expect(store).toContain("restart: unless-stopped");
  });
});
