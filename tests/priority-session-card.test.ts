import { describe, expect, it } from "vitest";
import { priorityRows } from "@/lib/priority";

const NOW = Date.parse("2026-12-16T22:00:00Z") / 1000;
const card = (number: number, labels: string[], lane = "ready-for-agent") => ({
  repo: "collector",
  number,
  lane,
  created: "2026-12-16T21:00:00Z",
  title: "Push the clean tree",
  url: `https://github.com/example-org/collector/issues/${number}`,
  labels,
});
const rows = (cards: ReturnType<typeof card>[]) => priorityRows({ weekCards: cards, now: NOW }).live;

describe("a card only a session with the owner can work is a Priority task (the owner, 2026-12-16)", () => {
  it("lists a ready interactive-session card at once, whatever its age", () => {
    const [row] = rows([card(618, ["interactive-session"])]);
    expect(row?.card).toEqual({ repo: "collector", number: 618 });
    expect(row?.text).toBe("collector#618 waits for you in a session: Push the clean tree");
  });

  it("says interactive session when the owner hovers the row", () => {
    const [row] = rows([card(618, ["interactive-session"])]);
    expect(row?.tip?.text).toContain("interactive session");
  });

  it("leaves out a ready card a lane agent can take", () => {
    expect(rows([card(619, [])])).toEqual([]);
  });

  it("leaves out an interactive-session card once it is done", () => {
    expect(rows([card(618, ["interactive-session"], "done")])).toEqual([]);
  });
});
