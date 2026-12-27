import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { checkCardWrite, eventText } from "@/lib/card-store";
import { moveTime } from "@/lib/journey";

const page = vi.hoisted(() => ({
  store: null as { card: any; events: any[]; comments?: any[] } | null,
  error: null as Error | null,
  journey: { card: null, moves: [] } as any,
}));

vi.mock("@/components/data", async () => {
  const actual = await vi.importActual<typeof import("@/components/data")>("@/components/data");
  return {
    ...actual,
    useApi: (key: string) =>
      key.startsWith("/api/card-store")
        ? { data: page.error ? undefined : page.store, error: page.error, mutate: async () => {} }
        : { data: page.journey, error: null, mutate: async () => {} },
  };
});

vi.mock("@/components/journey", () => ({
  JourneyPage: ({ repo, number }: { repo: string; number: number }) =>
    createElement("p", null, `the journey page for ${repo}#${number}`),
}));

const { CardPage } = await import("@/components/store-card");
const { SideProvider } = await import("@/components/side");

const AT = "2026-12-02T21:10:00.000Z";
const CREATED = "2026-12-02T20:30:00.000Z";

const card = {
  repo: "example-org/collector",
  number: 422,
  title: "Card store: a card page with its history",
  body: "## Outcome\n\nChange a card's **status** on the page.",
  status: "ready-for-agent",
  priority: "P1",
  type: "feature",
  area: "agents",
  attachments: [],
  createdAt: CREATED,
  updatedAt: AT,
};

const events = [
  { at: CREATED, who: "owner", field: "card", oldValue: null, newValue: null },
  { at: AT, who: "owner", field: "status", oldValue: "needs-triage", newValue: "ready-for-agent" },
];

const comments = [
  {
    id: 9,
    at: AT,
    who: "owner",
    body: "The **map** is flat.",
    attachments: [{ id: 7, name: "flat.png", type: "image/png", size: 68 }],
  },
  { id: 10, at: AT, who: "owner", body: "Only words.", attachments: [] },
];

const render = (side: "mac" | "phone" = "mac") =>
  renderToStaticMarkup(
    createElement(SideProvider, { side }, createElement(CardPage, { repo: "collector", number: 422 })),
  );

describe("the card page the store answers (collector#422)", () => {
  it("draws the card's fields and its description as Markdown", () => {
    page.store = { card, events };
    page.error = null;
    const html = render();
    expect(html).toContain("example-org/collector#422");
    expect(html).toContain(card.title);
    expect(html).toContain("<h2>Outcome</h2>");
    expect(html).toContain("<strong>status</strong>");
    expect(html).toContain(">ready-for-agent<");
    expect(html).toContain(">P1<");
    expect(html).toContain(">feature<");
    expect(html).toContain(">agents<");
  });

  it("opens an old link and shows the card's new number", () => {
    page.store = { card, events };
    page.error = null;
    const html = renderToStaticMarkup(
      createElement(SideProvider, { side: "mac" }, createElement(CardPage, { repo: "collector", number: 1 })),
    );
    expect(html).toContain('aria-label="example-org/collector#422"');
    expect(html).toContain(">#422<");
    expect(html).not.toContain(">#1<");
  });

  it("shows the status change with who made it and the time, newest first", () => {
    page.store = { card, events };
    page.error = null;
    const html = render();
    expect(html).toContain("owner moved this to ready-for-agent");
    expect(html).toContain("owner created this card");
    expect(html).toContain(moveTime(AT));
    expect(html.indexOf("owner moved this to ready-for-agent")).toBeLessThan(html.indexOf("owner created this card"));
  });

  it("draws the description's screenshots under it", () => {
    page.store = {
      card: { ...card, attachments: [{ id: 11, name: "board.png", type: "image/png", size: 68 }] },
      events,
    };
    const html = render();
    expect(html).toContain('class="card-files"');
    expect(html).toContain('src="/api/card-store/attachment?repo=collector&amp;n=422&amp;id=11"');
    expect(html).toContain('alt="board.png"');
  });

  it("draws each comment as Markdown with its image inside it", () => {
    page.store = { card, events, comments };
    const html = render();
    expect(html).toContain("The <strong>map</strong> is flat.");
    expect(html).toContain("Only words.");
    expect(html).toContain('src="/api/card-store/attachment?repo=collector&amp;n=422&amp;id=7"');
    expect(html).toContain('alt="flat.png"');
    expect(html).toContain(">owner<");
    expect(html).toContain(moveTime(AT));
  });

  it("counts the comments, and says so when there are none", () => {
    page.store = { card, events, comments };
    expect(render()).toContain(">2<");
    page.store = { card, events, comments: [] };
    const html = render();
    expect(html).toContain("No comments yet.");
    expect(html).toContain(">0<");
  });

  it("offers a comment form with a screenshot field, and no send while it is empty", () => {
    page.store = { card, events, comments: [] };
    const html = render();
    expect(html).toContain('class="fields comment-form"');
    expect(html).toContain("<textarea");
    expect(html).toContain('type="file"');
    expect(html).toContain('accept="image/png,image/jpeg,image/gif,image/webp"');
    expect(html).toContain("disabled");
    expect(html).toContain(">Send</button>");
  });

  it("draws the form that changes the four fields", () => {
    page.store = { card, events };
    const html = render();
    expect(html).toContain('class="fields card-edit"');
    for (const label of ["Status", "Priority", "Type", "Area"]) expect(html).toContain(`<label>${label}`);
    for (const value of ["needs-triage", "closed", "P3", "bug", "chore", "security"]) {
      expect(html).toContain(`value="${value}"`);
    }
    expect(html).toContain(">Save</button>");
  });

  it("leaves the done lanes out of the phone's list", () => {
    page.store = { card, events };
    const onMac = render("mac");
    const onPhone = render("phone");
    expect(onMac).toContain('value="closed"');
    expect(onPhone).not.toContain('value="closed"');
    expect(onPhone).toContain('value="ready-for-human"');
  });

  it("shows the cards that block it as links, and the date, target and reason it waits for", () => {
    page.store = {
      card: {
        ...card,
        blockedBy: [
          { repo: "example-org/collector", number: 429, title: "the red bar", status: "needs-triage" },
          { repo: "example-org/situation", number: 12, title: "another card", status: "ready-for-agent" },
        ],
        notBefore: { at: "2026-12-05", status: "ready-for-agent", reason: "waiting on the store" },
      },
      events,
    };
    page.error = null;
    const html = render();
    expect(html).toContain("Blocked by");
    expect(html).toContain('href="#/card/collector/429"');
    expect(html).toContain("collector#429");
    expect(html).toContain('href="#/card/situation/12"');
    expect(html).toContain("situation#12");
    expect(html).toContain("Not before");
    expect(html).toContain("2026-12-05");
    expect(html).toContain("waiting on the store");
  });

  it("says a card waits for nothing when the store answers neither field", () => {
    page.store = { card, events };
    page.error = null;
    const html = render();
    expect(html).toContain("Blocked by");
    expect(html).toContain("Not before");
    expect(html).toContain(">nothing<");
    expect(html).toContain(">no date<");
  });

  it("falls back to the GitHub journey page for a card the store does not hold", () => {
    page.store = { card: null, events: [] };
    expect(render()).toContain("the journey page for collector#422");
  });

  it("says why when the store does not answer, and does not fall back", () => {
    page.store = null;
    page.error = new Error("the card store did not answer: ECONNREFUSED");
    const html = render();
    expect(html).toContain("Could not read");
    expect(html).toContain('class="repo-card running-repo-card"');
    expect(html).toContain('aria-label="collector#422"');
    expect(html).toContain(">#422<");
    expect(html).not.toContain("Could not read collector#422");
    expect(html).toContain("did not answer");
    expect(html).not.toContain("the journey page");
    page.error = null;
  });
});

describe("the event's own words (collector#422)", () => {
  const said = (field: string, oldValue: string | null = null, newValue: string | null = null) =>
    eventText({ at: AT, who: "owner", field, oldValue, newValue });

  it("says what each field's change was", () => {
    expect(said("card")).toBe("owner created this card");
    expect(said("import")).toBe("owner imported this card");
    expect(said("comment", null, "The map is flat.")).toBe("owner commented");
    expect(said("title", "The map is flat.", "The map has heights.")).toBe(
      "owner changed the title to The map has heights.",
    );
    expect(said("body", "Before.", "After.")).toBe("owner changed the description");
    expect(said("updated-at", "2026-11-21T10:00:00.000Z", "2026-11-22T08:00:00.000Z")).toBe(
      "owner refreshed this card from GitHub",
    );
    expect(said("status", "needs-triage", "ready-for-agent")).toBe("owner moved this to ready-for-agent");
    expect(said("priority", "P2", "P1")).toBe("owner set the priority to P1");
    expect(said("type", "chore", "feature")).toBe("owner set the type to feature");
    expect(said("area", "ui", "infra")).toBe("owner set the area to infra");
    expect(said("blocked-by", null, "collector#429")).toBe("owner blocked this by collector#429");
    expect(said("blocked-by", "collector#429", null)).toBe("owner removed the blocker collector#429");
    expect(
      said("not-before", null, JSON.stringify({ at: "2026-12-05", status: "ready-for-agent", reason: "the store" })),
    ).toBe("owner set this to not start before 2026-12-05, to move to ready-for-agent: the store");
    expect(said("not-before", "{}", null)).toBe("owner cleared the schedule");
  });
});

describe("a write from the page names the card and one field (collector#422)", () => {
  it("takes a full repo, a number and any of the four fields", () => {
    expect(checkCardWrite({ repo: "example-org/collector", number: 422, status: "ready-for-human" })).toEqual({
      ok: true,
      write: { repo: "example-org/collector", number: 422, status: "ready-for-human" },
    });
    expect(checkCardWrite({ repo: "example-org/collector", number: 422, area: null }).ok).toBe(false);
    expect(checkCardWrite({ repo: "example-org/collector", number: 422, area: "infra" }).ok).toBe(true);
  });

  it("refuses a card that is not owner/name, and a body that names no field", () => {
    expect(checkCardWrite({ repo: "collector", number: 422, status: "ready-for-human" }).ok).toBe(false);
    expect(checkCardWrite({ repo: "../x/collector", number: 422, status: "needs-info" }).ok).toBe(false);
    const empty = checkCardWrite({ repo: "example-org/collector", number: 422 });
    expect(empty.ok ? "" : empty.why).toContain("A change sets a status");
    expect(checkCardWrite({ repo: "example-org/collector", number: 0, status: "needs-info" }).ok).toBe(false);
  });
});
