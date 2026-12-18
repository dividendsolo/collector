import { describe, expect, it } from "vitest";
import { OWNER_FALLBACK, ownerKey, ownerName } from "@/lib/owner";

describe("The owner's name is configured, never a person in the source (the owner, 2026-12-11)", () => {
  it("falls back to a neutral name when nothing is set", () => {
    expect(ownerKey(undefined)).toBe(OWNER_FALLBACK);
    expect(ownerKey("")).toBe(OWNER_FALLBACK);
    expect(ownerKey("   ")).toBe(OWNER_FALLBACK);
    expect(ownerName(undefined)).toBe("You");
    expect(ownerName("")).toBe("You");
  });

  it("takes the name it is given, lowercased for the key and capitalised for the page", () => {
    expect(ownerKey("Ada")).toBe("ada");
    expect(ownerKey("  ada  ")).toBe("ada");
    expect(ownerName("ada")).toBe("Ada");
    expect(ownerName("  ada  ")).toBe("Ada");
  });

  it("falls back to the generic word, so no person's name ships in the source", () => {
    expect(OWNER_FALLBACK).toBe("owner");
    expect(ownerName(undefined)).toBe("You");
  });

  it("takes the fallback it is given, so a caller that needs no name gets none", () => {
    expect(ownerName(undefined, "")).toBe("");
    expect(ownerName("   ", "")).toBe("");
    expect(ownerName("ada", "")).toBe("Ada");
  });
});
