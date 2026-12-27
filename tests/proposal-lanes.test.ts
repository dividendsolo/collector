import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SideProvider } from "@/components/side";
import { money } from "@/lib/format";
import { ref, TRANSITION } from "@/lib/motion";
import { PROPOSAL_STATUSES, type Proposal } from "@/lib/proposals";
import { PAGE_CSS } from "./page-css";

const api = vi.hoisted(() => ({ data: {} as Record<string, any> }));

vi.mock("@/components/data", async () => {
  const actual = await vi.importActual<typeof import("@/components/data")>("@/components/data");
  return {
    ...actual,
    useApi: (key: string) => ({ data: api.data[key], mutate: async () => {} }),
  };
});

const { ProposalsPage } = await import("@/components/proposals");

const base = (id: string, status: Proposal["status"], over: Partial<Proposal> = {}): Proposal => ({
  id,
  client: "Acme Corp",
  title: "Website rebuild",
  amount: 5000,
  currency: "USD",
  email: "ada@example.com",
  status,
  sent_at: null,
  decided_at: null,
  inquiry_at: null,
  notes: "",
  what: "website",
  budget: "5k-15k",
  decides: "my-company",
  live_by: "2027-02-01",
  letter: null,
  source: null,
  lead_id: null,
  created_at: 1,
  updated_at: 1,
  ...over,
});

const checks = [
  { name: "what", state: "passed", reason: "What: A website" },
  { name: "budget", state: "flagged", reason: "Budget: Not sure yet, so ask" },
  { name: "live_by", state: "missing", reason: "Live by: not stated" },
];

const proposals: Proposal[] = [
  base("p1", "draft", {
    notes: "We need a site that we can update without a developer.",
    inquiry_at: "2026-12-01",
    source: "proposals/p1.md",
  }),
  base("p2", "waiting", { client: "Northwind", title: "Storefront" }),
  base("p3", "pending", { client: "Globex", title: "Portal" }),
  base("p4", "approved", { client: "Initech", title: "Intranet" }),
  base("p5", "rejected", { client: "Umbrella", title: "Landing page" }),
];

const load = (list: Proposal[] = proposals, withChecks = true) => {
  api.data = {
    "/api/proposals": {
      proposals: list,
      pipeline: [],
      kept: "proposals.json",
      checks: withChecks ? { p1: checks } : {},
    },
  };
};

const draw = (side: "mac" | "phone") =>
  renderToStaticMarkup(createElement(SideProvider, { side }, createElement(ProposalsPage)));

const lanesOf = (html: string) => {
  const out: { status: string; html: string; heading: string; ids: string[] }[] = [];
  const re = /<section class="proposal-lane"[^>]*data-status="([^"]+)"[^>]*>([\s\S]*?)<\/section>/g;
  for (const m of html.matchAll(re)) {
    out.push({
      status: m[1],
      html: m[2],
      heading: m[2].match(/<h3[^>]*>([^<]+)<\/h3>/)?.[1] || "",
      ids: [...m[2].matchAll(/<article class="proposal-card" id="([^"]+)"/g)].map((x) => x[1]),
    });
  }
  return out;
};

describe("the Proposals page status lanes (collector#75)", () => {
  it("shows all six lanes in flow order, including an empty one, with each proposal in its status lane", () => {
    load();
    const html = draw("mac");
    const lanes = lanesOf(html);
    expect(lanes.map((l) => l.status)).toEqual([...PROPOSAL_STATUSES]);
    expect(lanes.map((l) => l.heading)).toEqual(["Draft", "Waiting", "Pending", "Approved", "Rejected", "Signed"]);
    expect(lanes.map((l) => l.ids)).toEqual([
      ["proposal-p1"],
      ["proposal-p2"],
      ["proposal-p3"],
      ["proposal-p4"],
      ["proposal-p5"],
      [],
    ]);
    const signed = lanes.find((l) => l.status === "signed");
    expect(signed?.html).toContain("Signed");
    expect(signed?.html).not.toContain("proposal-card");
  });

  it("shows all six lanes even when there are no proposals", () => {
    load([]);
    const html = draw("mac");
    const lanes = lanesOf(html);
    expect(lanes.map((l) => l.heading)).toEqual(["Draft", "Waiting", "Pending", "Approved", "Rejected", "Signed"]);
    expect(lanes.every((l) => l.ids.length === 0)).toBe(true);
  });

  it("keeps each card's details and actions: amount, checks, notes, inquiry, email, send, decisions, edit, delete", () => {
    load();
    const html = draw("mac");
    const lanes = lanesOf(html);
    const draft = lanes.find((l) => l.status === "draft")?.html || "";
    const pending = lanes.find((l) => l.status === "pending")?.html || "";
    expect(draft).toContain(money(5000, "USD"));
    expect(draft).toContain("Acme Corp");
    expect(draft).toContain("Website rebuild");
    expect(draft).toContain("ada@example.com");
    expect(draft).toContain('data-tip-title="The four checks: 1 flag, 1 missing"');
    expect(draft).toContain('aria-label="The four checks on Website rebuild: 1 flag, 1 missing"');
    expect(draft).toContain('data-tone="flag"');
    expect(draft).toContain('data-tip="We need a site that we can update without a developer."');
    expect(draft).toContain('data-tip-title="Notes"');
    expect(draft).toContain('data-tip="2026-12-01"');
    expect(draft).toContain('data-tip-title="Inquiry received"');
    expect(draft).toContain("Inquiry received 2026-12-01");
    expect(draft).toContain('href="/api/proposals/source?path=proposals%2Fp1.md"');
    expect(draft).toContain("Full email");
    expect(draft).toContain('aria-label="Send proposal for Website rebuild to ada@example.com"');
    expect(draft).toContain('aria-label="Edit Website rebuild"');
    expect(draft).toContain('aria-label="Delete Website rebuild"');
    expect(draft).not.toContain('aria-label="Approve Website rebuild"');
    expect(pending).toContain('aria-label="Approve Portal"');
    expect(pending).toContain('aria-label="Reject Portal"');
    expect(pending).not.toContain('aria-label="Send proposal');
  });

  it("renders the phone side read-only, with proposals and none of the write actions", () => {
    load();
    const html = draw("phone");
    const lanes = lanesOf(html);
    expect(lanes.map((l) => l.heading)).toEqual(["Draft", "Waiting", "Pending", "Approved", "Rejected", "Signed"]);
    expect(html).toContain("Website rebuild");
    expect(html).toContain("Storefront");
    expect(html).toContain("Portal");
    expect(html).toContain("Intranet");
    expect(html).toContain("Landing page");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("Add proposal");
    expect(html).not.toContain('aria-label="Approve ');
    expect(html).not.toContain('aria-label="Reject ');
    expect(html).not.toContain('aria-label="Edit ');
    expect(html).not.toContain('aria-label="Delete ');
    expect(html).not.toContain('aria-label="Send proposal');
  });

  it("gives each card its own transition name, so a decision glides it to the next lane", () => {
    load();
    const html = draw("mac");
    const cards = [...html.matchAll(/<article class="proposal-card"[^>]*>/g)].map((m) => m[0]);
    expect(cards).toHaveLength(proposals.length);
    const names = cards.map((tag) => (tag.match(/style="view-transition-name:([^";]+)/) || [])[1]);
    expect(names).toEqual(proposals.map((p) => `proposal-${p.id}-0`));
    expect(new Set(names).size).toBe(proposals.length);
  });

  it("moves the lanes as one contained group and runs each decision or delete inside the transition", () => {
    const css = PAGE_CSS;
    const wrap = css.slice(css.indexOf(".pages-wrap.proposals {"));
    expect(wrap.slice(0, wrap.indexOf("}")).replace(/\s+/g, " ")).toContain(
      `view-transition-name: ${ref(TRANSITION.proposalLanes)}; view-transition-group: contain;`,
    );
    expect(css).toContain(`::view-transition-group(${TRANSITION.proposalLanes.value}) {`);
    const source = readFileSync("components/proposals.tsx", "utf8");
    expect(source.match(/transitionOut\(\(\) => \{\s*mutate\(d, \{ revalidate: false \}\);\s*\}\);/g)).toHaveLength(2);
  });
});
