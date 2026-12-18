import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-ai-show-"));
const configPath = path.join(dir, "config.json");
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = configPath;

const calls = vi.hoisted(() => ({
  run: vi.fn(async () => [null, "no answer"] as [unknown, string]),
  addFallback: vi.fn(async () => []),
  removeFallbacks: vi.fn(async () => []),
  reorderFallbacks: vi.fn(async () => ({})),
  machines: [
    {
      name: "this machine",
      profiles: [{ name: "default", provider: "kimi-coding", fallbacks: ["minimax"] }],
    },
  ] as unknown[],
}));

vi.mock("@/lib/server/run", () => ({ run: calls.run, runText: calls.run }));
vi.mock("@/lib/server/machines", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/machines")>("@/lib/server/machines");
  return {
    ...actual,
    snapshot: {
      peek: () => ({ machines: calls.machines }),
      get: async () => ({ at: 0, machines: calls.machines, github: {}, jog: {} }),
    },
  };
});
vi.mock("@/lib/server/fallbacks", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/fallbacks")>("@/lib/server/fallbacks");
  return {
    ...actual,
    addFallback: calls.addFallback,
    removeFallbacks: calls.removeFallbacks,
    reorderFallbacks: calls.reorderFallbacks,
  };
});

const route = await import("@/app/api/ai-providers/route");
const { hideProvider, readAll, readableProviders, showProvider } = await import("@/lib/server/ai");

const post = (body: unknown) =>
  route.POST(
    new Request("http://127.0.0.1:4000/api/ai-providers", {
      method: "POST",
      headers: { host: "127.0.0.1:4000", "sec-fetch-site": "same-origin", "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
const get = () =>
  route.GET(new Request("http://127.0.0.1:4000/api/ai-providers", { headers: { host: "127.0.0.1:4000" } }));
const listed = () => (JSON.parse(fs.readFileSync(configPath, "utf8")).aiProviders ?? []) as string[];

beforeEach(() => {
  fs.writeFileSync(configPath, JSON.stringify({ aiProviders: [] }));
  calls.addFallback.mockClear();
  calls.removeFallbacks.mockClear();
  calls.reorderFallbacks.mockClear();
});

afterAll(() => {
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("showing a provider without touching any profile", () => {
  it("refuses a slug with no spend reader", async () => {
    const r = await post({ action: "show", provider: "deepseek" });
    expect(r.status).toBe(400);
    expect((await r.json()).why).toContain("reader");
    expect(listed()).toEqual([]);
  });

  it("writes the slug to aiProviders, adds its row, and runs no fallback write", async () => {
    const r = await post({ action: "show", provider: "anthropic" });
    expect(r.status).toBe(200);
    expect(listed()).toEqual(["anthropic"]);
    const rows = (await readAll()).providers;
    const row = rows.find((a) => a.provider === "anthropic");
    expect(row).toMatchObject({ provider: "anthropic", profiles: 0, shownOnly: true });
    expect(row?.removal).toBeUndefined();
    expect(rows.find((a) => a.provider === "kimi-coding")).toMatchObject({ profiles: 1 });
    expect(calls.addFallback).not.toHaveBeenCalled();
    expect(calls.removeFallbacks).not.toHaveBeenCalled();
    expect(calls.reorderFallbacks).not.toHaveBeenCalled();
  });

  it("offers only providers with a reader that are not already shown", async () => {
    expect(readableProviders()).toEqual(["anthropic", "nous", "kimi-coding", "minimax", "xai-oauth"]);
    const before = await (await get()).json();
    expect(before.showable).toEqual(["anthropic", "nous", "xai-oauth"]);
    await post({ action: "show", provider: "anthropic" });
    const after = await (await get()).json();
    expect(after.showable).toEqual(["nous", "xai-oauth"]);
  });

  it("hides a shown-only provider by taking the slug off aiProviders", async () => {
    showProvider("anthropic");
    const r = await post({ action: "hide", provider: "anthropic" });
    expect(r.status).toBe(200);
    expect(listed()).toEqual([]);
    expect((await readAll()).providers.some((a) => a.provider === "anthropic")).toBe(false);
    expect(calls.addFallback).not.toHaveBeenCalled();
  });

  it("leaves a provider the profiles use on the panel when its slug is hidden", async () => {
    showProvider("kimi-coding");
    hideProvider("kimi-coding");
    expect(listed()).toEqual([]);
    expect((await readAll()).providers.some((a) => a.provider === "kimi-coding" && a.profiles === 1)).toBe(true);
  });
});
