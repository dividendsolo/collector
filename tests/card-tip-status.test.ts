import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { cardStatus, TipTitle } from "@/components/card-tip";
import { issueStatus } from "@/lib/server/card";
import { storeTip } from "@/lib/server/card-store";
import { statusPill } from "@/lib/status-colors";
import { boardCard, liveBoard } from "./fixtures/live-state";
import { PAGE_CSS } from "./page-css";

const draw = (props: { title: string; repo?: string; status?: string | null }) =>
  renderToStaticMarkup(createElement(TipTitle, props));

const css = PAGE_CSS;
const cardTipCss = readFileSync(path.join(process.cwd(), "app", "panels", "card-tip.css"), "utf8");
const rule = (source: string, selector: string) => {
  const at = source.indexOf(`  ${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return source.slice(at, source.indexOf("\n  }", at));
};

describe("a card's status in the tooltip header", () => {
  it("shows the status label at the right end of the header row", () => {
    const html = draw({ title: "Fix it", repo: "agent-stack", status: "verify-in-progress" });
    expect(html).toContain('class="tip-repo"');
    expect(html).toContain("verify-in-progress");
    expect(html).toContain('class="tip-repo-name"');
    expect(html.indexOf('class="tip-repo-name"')).toBeLessThan(html.indexOf("verify-in-progress"));
  });

  it("wears the same pill and colours as the Current work and Waiting tables", () => {
    const html = draw({ title: "Fix it", repo: "agent-stack", status: "code-review" });
    expect(html).toContain(
      `class="pill card-tip-pill cron-pill journey-pill network-pill pages-pill projects-pill running-pill waiting-pill ${statusPill("code-review")}"`,
    );
    expect(html).toContain(
      'class="pill card-tip-pill cron-pill journey-pill network-pill pages-pill projects-pill running-pill waiting-pill board-blue"',
    );
    expect(html).toContain(">code-review<");
  });

  it("says closed for a closed card", () => {
    const html = draw({ title: "Fix it", repo: "agent-stack", status: "closed" });
    expect(html).toContain(
      'class="pill card-tip-pill cron-pill journey-pill network-pill pages-pill projects-pill running-pill waiting-pill"',
    );
    expect(html).toContain(">closed<");
  });

  it("shows no label for a card with no status", () => {
    const html = draw({ title: "Fix it", repo: "agent-stack" });
    expect(html).toContain('class="tip-repo"');
    expect(html).not.toContain('class="pill');
    expect(html).not.toContain("undefined");
  });

  it("leaves a tooltip that is not about a card alone", () => {
    const html = draw({ title: "Running now", status: "code-review" });
    expect(html).not.toContain("repo-mark");
    expect(html).not.toContain('class="pill');
    expect(html).toContain("Running now");
  });
});

describe("where the tooltip reads a card's status", () => {
  it("takes the lane the live board row shows, so a moved card is not stale", () => {
    const board = liveBoard({
      work: { cards: [boardCard({ repo: "beacon", number: 733, lane: "verify-in-progress" })] },
    });
    expect(cardStatus(board, "beacon", 733)).toBe("verify-in-progress");
  });

  it("takes a waiting card's lane from the waiting list too", () => {
    const board = liveBoard({
      tickets: {
        each: ["ready-for-human"],
        tickets: [{ repo: "beacon", number: 733, lane: "ready-for-human" } as never],
      },
    });
    expect(cardStatus(board, "beacon", 733)).toBe("ready-for-human");
  });

  it("says closed for a card the board just closed", () => {
    const board = liveBoard({
      work: {
        closed: [{ repo: "beacon", number: 733, lane: "ready-for-human", closed_at: 1 } as never],
      },
    });
    expect(cardStatus(board, "beacon", 733)).toBe("closed");
  });

  it("has no status for a card the board does not know, nor before the board loads", () => {
    expect(cardStatus(liveBoard(), "beacon", 733)).toBeUndefined();
    expect(cardStatus(null, "beacon", 733)).toBeUndefined();
  });
});

describe("the status /api/card sends", () => {
  const stored = (status: string) =>
    ({
      repo: "example-org/beacon",
      number: 733,
      title: "Fix it",
      body: "text",
      status,
      priority: "P2",
      type: "",
      area: "",
      labels: [],
      attachments: [],
      blockedBy: [],
      notBefore: null,
      createdAt: "",
      updatedAt: "",
    }) as never;

  it("sends a stored card's status, closed included", () => {
    expect(storeTip(stored("code-review")).status).toBe("code-review");
    expect(storeTip(stored("closed")).status).toBe("closed");
  });

  it("reads a GitHub issue's state as closed and its lane label as the status", () => {
    expect(issueStatus({ state: "CLOSED", labels: [{ name: "code-review" }] })).toBe("closed");
    expect(issueStatus({ state: "OPEN", labels: [{ name: "verify-in-progress" }] })).toBe("verify-in-progress");
  });

  it("sends no status when the issue has no status label", () => {
    expect(issueStatus({ state: "OPEN", labels: [{ name: "bug" }, { name: "P2" }] })).toBeUndefined();
    expect(issueStatus({ state: "OPEN" })).toBeUndefined();
  });
});

describe("the tooltip header's layout and colours", () => {
  it("puts the pill at the right end and never shrinks it", () => {
    const own = rule(cardTipCss, "#card-tip .tip-repo .card-tip-pill");
    expect(own).toMatch(/flex:\s*none/);
    expect(own).toMatch(/margin-left:\s*auto/);
  });

  it("cuts a long project name short before it pushes the label out", () => {
    const name = rule(cardTipCss, "#card-tip .tip-repo-name");
    expect(name).toMatch(/min-width:\s*0/);
    expect(name).toMatch(/overflow:\s*hidden/);
    expect(name).toMatch(/text-overflow:\s*ellipsis/);
    expect(name).toMatch(/white-space:\s*nowrap/);
  });

  it("keeps the pill's own colours instead of the tooltip's muted text", () => {
    expect(css).toContain("#card-tip span:where(:not(.pill))");
  });

  it("adds no second set of colours", () => {
    expect(cardTipCss).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(cardTipCss).not.toMatch(/\b(?:red|amber|orange|green|blue|violet)-(?:bg|line)\b/);
  });
});
