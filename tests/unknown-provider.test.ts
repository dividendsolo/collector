import { describe, expect, it } from "vitest";
import { providerRows, unknownProviders } from "@/lib/server/ai";
import { warnings } from "@/lib/server/warnings";

const catalog = new Set(["anthropic", "nous", "kimi-coding", "deepseek", "gemini"]);
const base = { github: {}, cfg: {}, services: [], domains: [], ticketsError: null, x: null, ai: [], catalog } as any;

const withStub = [
  { name: "buildbox", profiles: [{ name: "nous-402-proof", provider: "nousstub", fallbacks: ["kimi-coding"] }] },
];

describe("a provider Collector does not know (collector#370)", () => {
  it("makes no AI usage row, and one Priority tasks report naming it", () => {
    expect(providerRows(withStub, catalog)).toEqual([["kimi-coding", 1]]);
    expect(unknownProviders(withStub, catalog)).toEqual([{ provider: "nousstub", machines: ["buildbox"] }]);
    const rows = warnings({
      ...base,
      machines: withStub,
      ai: [{ provider: "kimi-coding", profiles: 1, kind: "plan" }],
    });
    const report = rows.filter((w) => w.text.includes("nousstub"));
    expect(report).toHaveLength(1);
    expect(report[0]).toMatchObject({ group: "cant-work", level: "warn" });
    expect(report[0].text).toBe(
      "Hermes profiles name a provider Collector does not know: nousstub (buildbox). The AI usage panel draws no row for it.",
    );
  });

  it("names each unknown provider and the machines that use it, once", () => {
    const rows = warnings({
      ...base,
      machines: [
        { name: "buildbox", profiles: [{ name: "p", provider: "nousstub" }] },
        { name: "workmac", profiles: [{ name: "q", provider: "stubx", fallbacks: ["nousstub"] }] },
      ],
    });
    expect(rows.map((w) => w.text)).toEqual([
      "Hermes profiles name 2 providers Collector does not know: nousstub (buildbox, workmac), stubx (workmac). The AI usage panel draws no row for them.",
    ]);
  });

  it("keeps every provider with a reader, unchanged", () => {
    const all = [
      {
        name: "buildbox",
        profiles: [
          { name: "a", provider: "nous" },
          { name: "b", provider: "minimax" },
          { name: "c", provider: "anthropic" },
          { name: "d", provider: "xai-oauth" },
          { name: "e", provider: "kimi-coding" },
          { name: "f", provider: "xai" },
        ],
      },
    ];
    expect(
      providerRows(all, catalog)
        .map(([slug]) => slug)
        .sort(),
    ).toEqual(["anthropic", "kimi-coding", "minimax", "nous", "xai", "xai-oauth"]);
    expect(unknownProviders(all, catalog)).toEqual([]);
    expect(warnings({ ...base, machines: all }).filter((w) => /does not know/.test(w.text))).toEqual([]);
  });

  it("keeps the row of a provider from the Hermes catalog that has no reader and no link", () => {
    const added = [
      { name: "buildbox", profiles: [{ name: "a", provider: "anthropic", fallbacks: ["deepseek", "nousstub"] }] },
    ];
    expect(providerRows(added, catalog)).toEqual([
      ["anthropic", 1],
      ["deepseek", 1],
    ]);
    expect(unknownProviders(added, catalog)).toEqual([{ provider: "nousstub", machines: ["buildbox"] }]);
    expect(warnings({ ...base, machines: added }).filter((w) => /deepseek/.test(w.text))).toEqual([]);
  });

  it("reports nothing and keeps every row while the Hermes catalog cannot be read", () => {
    const empty = new Set<string>();
    expect(providerRows(withStub, empty).map(([slug]) => slug)).toEqual(["nousstub", "kimi-coding"]);
    expect(unknownProviders(withStub, empty)).toEqual([]);
    expect(
      warnings({ ...base, catalog: empty, machines: withStub }).filter((w) => /does not know/.test(w.text)),
    ).toEqual([]);
  });
});
