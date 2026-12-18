import { describe, expect, it } from "vitest";
import { mergedTerm, searchQuery } from "@/lib/server/workstats";

describe("the Work panel's searches", () => {
  it("count merged PRs across every owner since a day", () => {
    expect(searchQuery("merged", "2026-11-11T00:00:00-05:00", ["dividendsolo", "example-user"])).toBe(
      "is:pr is:merged merged:>=2026-11-11T00:00:00-05:00 user:dividendsolo user:example-user",
    );
  });
  it("count merged PRs inside one bucket's own local range, for the history page", () => {
    expect(mergedTerm("2026-11-29T00:00:00-05:00", "2026-11-29T23:59:59-05:00")).toBe(
      "is:pr is:merged merged:2026-11-29T00:00:00-05:00..2026-11-29T23:59:59-05:00",
    );
  });
  it("count cards closed as done, as before", () => {
    expect(searchQuery("closed", "2026-10-12", ["dividendsolo"])).toBe(
      "is:issue is:closed reason:completed closed:>=2026-10-12 user:dividendsolo",
    );
  });
});
