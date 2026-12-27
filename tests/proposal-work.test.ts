import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { type FollowUpProposal, priorityRows, proposalsForYou, workDoneRows } from "@/lib/priority";
import { addProposalSchema } from "@/lib/proposal-schema";
import { countCards, type ProposalWork, workText } from "@/lib/proposal-work";

const api = vi.hoisted(() => ({ data: {} as Record<string, any> }));

vi.mock("@/components/data", async () => ({
  ...(await vi.importActual<typeof import("@/components/data")>("@/components/data")),
  useApi: (key: string) => ({ data: api.data[key], mutate: async () => {} }),
}));

const { ProposalsPage } = await import("@/components/proposals");

const won: FollowUpProposal = { id: "p1", client: "Ada Lovelace", status: "approved", sent_at: "2026-12-01" };
const card = (number: number, status: string) => ({ number, status });
const done = countCards([card(1, "closed"), card(2, "closed")]);

describe("the card count of a proposal", () => {
  it("counts every card that is not closed as open, blocked and scheduled ones too", () => {
    const work = countCards([card(1, "closed"), card(2, "blocked"), card(5, "scheduled")]);
    expect(work).toEqual({ total: 3, open: 2, last: 5 });
    expect(workText(work)).toBe("2 of 3 cards open");
  });

  it("says done only when there were cards and all are closed", () => {
    expect(workText(done)).toBe("All 2 cards done");
    expect(workText(countCards([]))).toBe("No cards yet");
    expect(workText({ why: "down" })).toBe("Cards not read");
  });
});

describe("the row that says to tell the client", () => {
  it("shows for an approved and a signed proposal with every card closed", () => {
    for (const status of ["approved", "signed"] as const)
      expect(workDoneRows([{ ...won, status }], { p1: done })).toMatchObject([
        { group: "money", text: "Tell Ada Lovelace the work is done" },
      ]);
  });

  it("stays away for any other status", () => {
    for (const status of ["draft", "waiting", "pending", "rejected"] as const)
      expect(workDoneRows([{ ...won, status }], { p1: done })).toEqual([]);
  });

  it("stays away with a card open, with no cards, with no repo and with a failed read", () => {
    const works: (ProposalWork | undefined)[] = [
      countCards([card(1, "closed"), card(2, "blocked")]),
      countCards([]),
      undefined,
      { why: "the card store did not answer" },
    ];
    for (const work of works) expect(workDoneRows([won], work ? { p1: work } : {})).toEqual([]);
  });

  it("leaves once dismissed, and comes back when a newer card is finished", () => {
    const { live } = priorityRows({ proposals: [won], proposalWork: { p1: done } });
    const key = live[0].ack?.key ?? "";
    expect(priorityRows({ proposals: [won], proposalWork: { p1: done }, acks: [key] }).live).toEqual([]);
    const more = countCards([card(1, "closed"), card(2, "closed"), card(3, "closed")]);
    expect(priorityRows({ proposals: [won], proposalWork: { p1: more }, acks: [key] }).live).toHaveLength(1);
  });

  it("counts in the Proposals tag until dismissed", () => {
    expect(proposalsForYou([won], [], "2026-12-25", { p1: done })).toBe(1);
    expect(proposalsForYou([won], ["proposal|p1|work-done|2"], "2026-12-25", { p1: done })).toBe(0);
  });
});

describe("the sites and the count on the proposal card", () => {
  const draw = (over: object, work: object) => {
    const proposal = {
      ...won,
      title: "Website",
      amount: 1,
      currency: "USD",
      email: null,
      decided_at: null,
      inquiry_at: null,
      notes: "",
      created_at: 1,
      updated_at: 1,
      ...over,
    };
    api.data = { "/api/proposals": { proposals: [proposal], pipeline: [], kept: "x", checks: {}, work } };
    return renderToStaticMarkup(createElement(ProposalsPage));
  };

  it("links production and stage", () => {
    const html = draw(
      { repo: "acme/site", live_url: "https://example.com", stage_url: "https://stage.example.com" },
      { p1: done },
    );
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('href="https://stage.example.com"');
    expect(html).toContain("All 2 cards done");
  });

  it("shows neither link nor count when nothing is set", () => {
    const html = draw({}, {});
    expect(html).not.toContain(">Production<");
    expect(html).not.toContain(">Stage<");
    expect(html).not.toContain("proposal-work");
  });
});

describe("the fields a proposal takes", () => {
  const valid = { client: "Ada", title: "Website", amount: 1, currency: "USD", status: "draft" };
  const takes = (over: object) => addProposalSchema.safeParse({ ...valid, ...over }).success;

  it("takes web links and an owner/name repo, and refuses the rest", () => {
    expect(takes({ repo: "acme/site", live_url: "https://example.com", stage_url: null })).toBe(true);
    expect(takes({ live_url: "javascript:alert(1)" })).toBe(false);
    expect(takes({ stage_url: "example.com" })).toBe(false);
    expect(takes({ repo: "site" })).toBe(false);
  });
});
