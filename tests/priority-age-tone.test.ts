import { describe, expect, it } from "vitest";
import { ageTone, weekWaitRows } from "@/lib/priority";
import { PAGE_CSS } from "./page-css";

const now = Date.parse("2026-12-07T17:00:00Z") / 1000;
const daysAgo = (d: number) => new Date((now - d * 86_400) * 1000).toISOString();

describe("a card that waits on the owner shows how late it is", () => {
  it("is plain up to two days", () => {
    expect(ageTone(daysAgo(0.5), now)).toBe("");
    expect(ageTone(daysAgo(2), now)).toBe("");
  });

  it("turns amber after two days", () => {
    expect(ageTone(daysAgo(2.1), now)).toBe("long");
    expect(ageTone(daysAgo(7), now)).toBe("long");
  });

  it("turns red after seven days", () => {
    expect(ageTone(daysAgo(7.1), now)).toBe("stuck");
    expect(ageTone(daysAgo(21), now)).toBe("stuck");
  });

  it("is plain when the date is missing", () => {
    expect(ageTone(undefined, now)).toBe("");
    expect(ageTone("not a date", now)).toBe("");
  });

  it("makes every Priority tasks row over a week on the board red", () => {
    const [row] = weekWaitRows(
      [
        {
          repo: "pointy",
          number: 317,
          title: "card",
          url: "https://github.com/example-org/pointy/issues/317",
          lane: "needs-info",
          created: daysAgo(21),
          since: daysAgo(21),
        },
      ],
      now,
    );
    expect(row).toMatchObject({ tone: "stuck", level: "error" });
  });
});

describe("Waiting on you colors its Opened column the same way", async () => {
  const { readFileSync } = await import("node:fs");
  const dashboard = readFileSync("components/waiting.tsx", "utf8");
  const css = PAGE_CSS;

  it("gives the Opened cell the card's tone", () => {
    expect(dashboard).toContain("<td className={`num ${ageTone(t.created)}`.trim()}>{ago(t.created)}</td>");
  });

  it("paints a long wait amber and a stuck wait red", () => {
    expect(css).toMatch(/td\.long \{\s*color: var\(--amber\);/);
    expect(css).toMatch(/td\.stuck,\s*\.stuck \{\s*color: var\(--red\);/);
    expect(css).toMatch(/\.alert \.priority-tasks-since\.long \{\s*color: var\(--amber\);/);
    expect(css).toMatch(/\.alert \.priority-tasks-since\.stuck \{\s*color: var\(--red\);/);
  });
});
