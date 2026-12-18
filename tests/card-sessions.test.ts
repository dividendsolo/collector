import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("Collector's own session-to-card record", () => {
  it("writes and reads the card link in its own state file, and ignores a broken file", async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collector-card-sessions-")));
    vi.resetModules();
    vi.stubEnv("COLLECTOR_STATE_DIR", dir);
    vi.stubEnv("COLLECTOR_CONFIG", "");
    const { CARD_SESSIONS_PATH } = await import("@/lib/server/paths");
    const { readCardSessions, recordCardSession } = await import("@/lib/server/card-sessions");
    expect(CARD_SESSIONS_PATH).toBe(path.join(dir, "session-cards.json"));
    const entry = { repo: "app", number: 7, action: "hermes" as const, name: "builder", at: 100 };
    recordCardSession(entry);
    expect(readCardSessions()).toEqual({ "card/app#7": entry });
    fs.writeFileSync(CARD_SESSIONS_PATH, "not json");
    expect(readCardSessions()).toEqual({});
    fs.writeFileSync(CARD_SESSIONS_PATH, JSON.stringify({ "card/app#8": { repo: "app", number: 8 } }));
    expect(readCardSessions()).toEqual({});
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
