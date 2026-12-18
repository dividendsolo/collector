import { describe, expect, it } from "vitest";
import { weekWaitRows } from "@/lib/priority";

const OLD = "2026-10-01T00:00:00Z";
const NOW = Date.parse("2026-12-04T00:00:00Z") / 1000;

const card = (repo: string, number: number, lane: string, blockers: { ref: string; open?: boolean }[] = []) => ({
  repo,
  number,
  lane,
  title: `${repo}#${number}`,
  url: `https://github.com/example-org/${repo}/issues/${number}`,
  created: OLD,
  blockers: blockers.map((b) => ({
    ref: b.ref,
    url: `https://github.com/example-org/${b.ref.replace("#", "/issues/")}`,
    open: b.open ?? true,
  })),
});

const closed = (ref: string) => ({ ref, open: false });

const rowFor = (rows: ReturnType<typeof weekWaitRows>, repo: string, number: number) =>
  rows.find((r) => r.card.repo === repo && r.card.number === number);

describe("a blocker that is closed", () => {
  it("is not named, because a closed card blocks nothing", () => {
    const rows = weekWaitRows(
      [
        card("dividend-solo", 144, "blocked", [{ ref: "dividend-solo#146" }]),
        card("dividend-solo", 146, "blocked", [closed("northwind#959"), { ref: "beacon#658" }]),
        card("beacon", 658, "needs-info"),
      ],
      NOW,
    );
    const row = rowFor(rows, "dividend-solo", 144);
    expect(row?.blockers.map((l) => `${l.repo}#${l.number}`)).toEqual(["dividend-solo#146", "beacon#658"]);
    expect(row?.text).not.toContain("959");
  });

  it("leaves a card with no open blocker reading as its own lane, not as blocked", () => {
    const rows = weekWaitRows([card("dividend-solo", 146, "blocked", [closed("northwind#959")])], NOW);
    const row = rowFor(rows, "dividend-solo", 146);
    expect(row?.blockers).toEqual([]);
    expect(row?.text).not.toContain("959");
    expect(row?.text).not.toContain("blocked by");
  });

  it("never prints the word closed as a lane, because such a card is dropped", () => {
    const rows = weekWaitRows(
      [
        card("dividend-solo", 144, "blocked", [{ ref: "dividend-solo#146" }]),
        card("dividend-solo", 146, "blocked", [closed("northwind#959")]),
      ],
      NOW,
    );
    expect(rows.some((r) => r.text.includes("closed"))).toBe(false);
    expect(rows.some((r) => r.blockers.some((l) => l.lane === "closed"))).toBe(false);
  });
});

describe("an open blocker", () => {
  it("is named, so a real block is not hidden", () => {
    const rows = weekWaitRows(
      [
        card("dividend-solo", 144, "blocked", [{ ref: "dividend-solo#146" }]),
        card("dividend-solo", 146, "needs-triage"),
      ],
      NOW,
    );
    const row = rowFor(rows, "dividend-solo", 144);
    expect(row?.blockers.map((l) => `${l.repo}#${l.number}`)).toEqual(["dividend-solo#146"]);
    expect(row?.text).toContain("blocked by dividend-solo#146");
  });

  it("is named even when the closed one comes first", () => {
    const rows = weekWaitRows(
      [
        card("dividend-solo", 144, "blocked", [closed("northwind#959"), { ref: "dividend-solo#146" }]),
        card("dividend-solo", 146, "needs-triage"),
      ],
      NOW,
    );
    expect(rowFor(rows, "dividend-solo", 144)?.blockers.map((l) => `${l.repo}#${l.number}`)).toEqual([
      "dividend-solo#146",
    ]);
  });
});
