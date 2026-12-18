import { describe, expect, it } from "vitest";
import { providerRows } from "@/lib/server/ai";

const KNOWN = new Set(["anthropic", "kimi-coding"]);

describe("the AI usage panel's rows", () => {
  it("counts a profile on two machines once", () => {
    const machines = [
      {
        name: "workmac",
        profiles: [
          { name: "darndest-builder", provider: "anthropic" },
          { name: "waiting-crew", provider: "claude-sdk" },
        ],
      },
      { name: "buildbox", profiles: [{ name: "darndest-builder", provider: "anthropic" }] },
    ];
    expect(Object.fromEntries(providerRows(machines, KNOWN))).toEqual({ anthropic: 2 });
  });

  it("still counts a fallback provider, once per name, and sorts the most used first", () => {
    const machines = [
      {
        name: "workmac",
        profiles: [
          { name: "a", provider: "anthropic", fallbacks: ["kimi-coding"] },
          { name: "b", provider: "kimi-coding" },
        ],
      },
      { name: "buildbox", profiles: [{ name: "a", provider: "anthropic", fallbacks: ["kimi-coding"] }] },
    ];
    expect(providerRows(machines, KNOWN)).toEqual([
      ["kimi-coding", 2],
      ["anthropic", 1],
    ]);
  });

  it("covers a Claude login with the Anthropic row", () => {
    expect(
      providerRows([{ name: "buildbox", profiles: [{ name: "waiting-crew", provider: "claude-sdk" }] }], KNOWN),
    ).toEqual([["anthropic", 1]]);
  });
});
