import { describe, expect, it } from "vitest";
import {
  type Check,
  checkBadge,
  checkRules,
  checksOf,
  checkTone,
  DEFAULT_CHECK_RULES,
  localDay,
} from "@/lib/proposal-checks";

type Answers = Parameters<typeof checksOf>[0];

const answers = (over: Partial<Answers> = {}): Answers => ({
  what: null,
  budget: null,
  decides: null,
  live_by: null,
  ...over,
});

const checks = (over: Partial<Answers> = {}, rules = DEFAULT_CHECK_RULES, today = "2026-12-15") =>
  checksOf(answers(over), rules, today);

const one = (name: Check["name"], over: Partial<Answers> = {}, rules = DEFAULT_CHECK_RULES, today = "2026-12-15") => {
  const found = checks(over, rules, today).find((c) => c.name === name);
  if (!found) throw new Error(`no ${name} check`);
  return found;
};

describe("a proposal that answers nothing", () => {
  it("has every check missing, and each reason says which answer it wants", () => {
    expect(checks().map((c) => [c.name, c.state])).toEqual([
      ["what", "missing"],
      ["budget", "missing"],
      ["decides", "missing"],
      ["live_by", "missing"],
    ]);
    expect(checks().map((c) => c.reason)).toEqual([
      "What: not stated",
      "Budget: not stated",
      "Who decides: not stated",
      "Live by: not stated",
    ]);
  });
});

describe("what (fit)", () => {
  it("passes a kind of work the settings say he takes, and names it", () => {
    expect(one("what", { what: "website" })).toEqual({ name: "what", state: "passed", reason: "What: A website" });
    expect(one("what", { what: "agent-crew" }).state).toBe("passed");
  });

  it("flags the kinds he does not take, with the one that is not his in the reason", () => {
    expect(one("what", { what: "other" })).toEqual({
      name: "what",
      state: "flagged",
      reason: "What: Something else, a kind of work you do not take",
    });
    expect(one("what", { what: "web-app" }, { ...DEFAULT_CHECK_RULES, takes: ["website"] })).toEqual({
      name: "what",
      state: "flagged",
      reason: "What: A web app, a kind of work you do not take",
    });
  });
});

describe("budget", () => {
  const rules = { ...DEFAULT_CHECK_RULES, minimumBudget: 2_000 };

  it("passes a range that reaches the minimum he takes, and names the range", () => {
    expect(one("budget", { budget: "1k-5k" }, rules)).toEqual({
      name: "budget",
      state: "passed",
      reason: "Budget: $1,000 to $5,000",
    });
    expect(one("budget", { budget: "15k-plus" }, rules).state).toBe("passed");
  });

  it("flags a range that stops under his minimum, with both numbers in the reason", () => {
    expect(one("budget", { budget: "under-1k" }, rules)).toEqual({
      name: "budget",
      state: "flagged",
      reason: "Budget: Under $1,000, under your $2,000 minimum",
    });
    expect(one("budget", { budget: "under-1k" }, { ...DEFAULT_CHECK_RULES, minimumBudget: 0 }).state).toBe("passed");
  });

  it("flags a visitor who does not know the budget yet", () => {
    expect(one("budget", { budget: "not-sure" }, rules)).toEqual({
      name: "budget",
      state: "flagged",
      reason: "Budget: Not sure yet, so ask",
    });
  });
});

describe("who decides", () => {
  it("passes the person and their company, and names which", () => {
    expect(one("decides", { decides: "me" })).toEqual({
      name: "decides",
      state: "passed",
      reason: "Who decides: Me",
    });
    expect(one("decides", { decides: "my-company" }).state).toBe("passed");
  });

  it("flags someone else signing, so the first call looks for the decider", () => {
    expect(one("decides", { decides: "someone-else" })).toEqual({
      name: "decides",
      state: "flagged",
      reason: "Who decides: Someone else, so ask who signs",
    });
  });
});

describe("live by", () => {
  it("passes a day that has not come and a day that is today", () => {
    expect(one("live_by", { live_by: "2026-12-15" })).toEqual({
      name: "live_by",
      state: "passed",
      reason: "Live by: 2026-12-15",
    });
    expect(one("live_by", { live_by: "2027-03-01" }).state).toBe("passed");
  });

  it("flags a day that has passed, and says it has", () => {
    expect(one("live_by", { live_by: "2026-12-14" })).toEqual({
      name: "live_by",
      state: "flagged",
      reason: "Live by: 2026-12-14 has passed",
    });
  });
});

describe("the badge the table wears", () => {
  const rules = { ...DEFAULT_CHECK_RULES, minimumBudget: 2_000 };
  const all = {
    what: "website",
    budget: "5k-15k",
    decides: "me",
    live_by: "2027-01-02",
  } as const;
  const allChecks = (over: Partial<Answers> = {}) => checks({ ...all, ...over }, rules);

  it("says Qualified only when every check passed", () => {
    expect(checkBadge(checks(all, rules))).toBe("Qualified");
    expect(checkTone(checks(all, rules))).toBe("ok");
  });

  it("counts the flags and the missing answers, each in its own number", () => {
    expect(checkBadge(allChecks({ budget: "under-1k" }))).toBe("1 flag");
    expect(checkBadge(checks({ what: null, budget: null, decides: "me", live_by: "2027-01-02" }, rules))).toBe(
      "2 missing",
    );
    expect(checkBadge(allChecks({ budget: "not-sure", decides: "someone-else" }))).toBe("2 flags");
    expect(checkBadge(allChecks({ budget: "under-1k", decides: null }))).toBe("1 flag, 1 missing");
  });

  it("takes the tone of its worst check: a flag is amber, only missing answers are quiet", () => {
    expect(checkTone(allChecks({ budget: "under-1k" }))).toBe("flag");
    expect(checkTone(allChecks({ budget: "under-1k", decides: null }))).toBe("flag");
    expect(checkTone(allChecks({ decides: null }))).toBe("missing");
  });
});

describe("the rules set in config.json", () => {
  it("takes no minimum and the three kinds of work, when config.json says nothing", () => {
    expect(checkRules(undefined)).toEqual(DEFAULT_CHECK_RULES);
    expect(DEFAULT_CHECK_RULES).toEqual({
      minimumBudget: 0,
      takes: ["website", "web-app", "agent-crew"],
    });
  });

  it("reads his minimum and the kinds he takes, spelled with a space or a dash", () => {
    expect(checkRules({ minimum_budget: 2_000, takes: ["website", "web app"] })).toEqual({
      minimumBudget: 2_000,
      takes: ["website", "web-app"],
    });
  });

  it("ignores a value it cannot use, and keeps the defaults", () => {
    expect(checkRules({ minimum_budget: "2000", takes: "website" })).toEqual(DEFAULT_CHECK_RULES);
    expect(checkRules(null)).toEqual(DEFAULT_CHECK_RULES);
  });
});

describe("today, as the machine's own day", () => {
  it("is YYYY-MM-DD in the machine's zone, not UTC", () => {
    expect(localDay(new Date(2026, 11, 15, 23, 30))).toBe("2026-12-15");
    expect(localDay(new Date(2026, 0, 2, 0, 5))).toBe("2026-01-02");
  });
});
