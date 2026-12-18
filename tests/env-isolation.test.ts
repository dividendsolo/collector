import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { secret } from "@/lib/server/env";
import { ENV_PATH } from "@/lib/server/paths";

describe("no test reads the machine's real .env", () => {
  it("points every test at the empty fixture, never the repo's own .env", () => {
    expect(ENV_PATH).toBe(path.join(process.cwd(), "tests", "fixtures", "no-secrets.env.fixture"));
    expect(readFileSync(ENV_PATH, "utf8").trim()).toBe("");
  });

  it("gives no card store key to a test, so no test can reach the live store", () => {
    expect(secret("CARD_STORE_KEY")).toBe("");
    expect(secret("CARD_STORE_URL")).toBe("");
  });
});
