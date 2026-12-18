import { describe, expect, it } from "vitest";
import { grokLoginFailed, grokNoLogin, xSearchSkill } from "@/lib/server/ai";

describe("the skill that searches X through the Grok login (collector#665)", () => {
  it("reads the configured skill, and none when the key is left out", () => {
    expect(xSearchSkill({ x_skill: "xresearch" })).toBe("xresearch");
    expect(xSearchSkill({})).toBeNull();
    expect(xSearchSkill({ x_skill: "  " })).toBeNull();
  });

  it("names the skill in every Grok login alert when it is configured", () => {
    const skill = xSearchSkill({ x_skill: "xresearch" });
    expect(grokNoLogin(skill).alert).toBe("Grok: no login in Hermes, so xresearch cannot search X");
    const failed = grokLoginFailed("HTTP 401", skill);
    expect(failed.note).toBe("Login failed (HTTP 401): log in again for xresearch");
    expect(failed.alert).toBe("Grok login failed, so xresearch cannot search X: log in again");
  });

  it("names no skill in the Grok login alerts when the key is left out", () => {
    const skill = xSearchSkill({});
    expect(grokNoLogin(skill).alert).toBe("Grok: no login in Hermes");
    const failed = grokLoginFailed("HTTP 401", skill);
    expect(failed.note).toBe("Login failed (HTTP 401): log in again");
    expect(failed.alert).toBe("Grok login failed: log in again");
  });
});
