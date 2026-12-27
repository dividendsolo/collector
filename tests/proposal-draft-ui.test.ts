import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SideProvider } from "@/components/side";

const api = vi.hoisted(() => ({ data: {} as Record<string, any> }));

vi.mock("@/components/data", async () => {
  const actual = await vi.importActual<typeof import("@/components/data")>("@/components/data");
  return {
    ...actual,
    useApi: (key: string) => ({ data: api.data[key], mutate: async () => {} }),
  };
});

process.env.NEXT_PUBLIC_COLLECTOR_OWNER = "ada";
const SIGNER = "Ada";
const { ProposalForm } = await import("@/components/proposal-form");
const { ProposalsPage } = await import("@/components/proposals");
const { letterOf } = await import("@/lib/proposal-letter");
type Proposal = import("@/lib/proposals").Proposal;

const row: Proposal = {
  id: "p1",
  client: "Acme Corp",
  title: "Website rebuild",
  amount: 5000,
  currency: "USD",
  email: "ada@example.com",
  status: "pending",
  sent_at: null,
  decided_at: null,
  inquiry_at: null,
  what: "website",
  budget: "5k-15k",
  decides: "my-company",
  live_by: "2027-02-01",
  notes: "We need a site that we can update without a developer.",
  letter: null,
  source: null,
  lead_id: null,
  created_at: 1,
  updated_at: 1,
};

const table = () => {
  api.data = { "/api/proposals": { proposals: [row], pipeline: [], kept: "proposals.json" } };
  return renderToStaticMarkup(createElement(SideProvider, { side: "mac" }, createElement(ProposalsPage)));
};

const draftOf = (letter: string) => ({
  repo: "",
  live_url: "",
  stage_url: "",
  id: row.id,
  client: row.client,
  email: row.email ?? "",
  title: row.title,
  amount: String(row.amount),
  currency: row.currency,
  status: row.status,
  sent_at: "",
  decided_at: "",
  inquiry_at: "",
  what: row.what ?? "",
  budget: row.budget ?? "",
  decides: row.decides ?? "",
  live_by: row.live_by ?? "",
  notes: row.notes,
  letter,
});

describe("Draft proposal on the Proposals page (collector#633)", () => {
  it("has no Draft proposal button, and Edit and Delete are icon buttons with hover copy", () => {
    const html = table();
    expect(html).not.toContain("Draft proposal");
    expect(html).toContain('aria-label="Edit Website rebuild"');
    expect(html).toContain('data-tip-title="Edit"');
    expect(html).toContain('href="#i-pencil"');
    expect(html).toContain('aria-label="Delete Website rebuild"');
    expect(html).toContain('data-tip-title="Delete"');
    expect(html).toContain('href="#i-trash"');
  });

  it("shows the fields the email is written from, so nothing it asks for is unfillable", () => {
    const html = renderToStaticMarkup(
      createElement(ProposalForm, { draft: draftOf(""), onSaved: () => {}, onCancel: () => {} }),
    );
    for (const label of ["What they want", "Budget", "Who decides", "Live by"]) expect(html).toContain(label);
    expect(html).toContain('<option value="website" selected="">A website</option>');
    expect(html).toContain('<option value="5k-15k" selected="">$5,000 to $15,000</option>');
    expect(html).toContain('<option value="my-company" selected="">My company</option>');
    expect(html).toContain('value="2027-02-01"');
  });

  it("shows the drafted email in an editable box, and the saved one when the row holds it", () => {
    const drafted = renderToStaticMarkup(
      createElement(ProposalForm, {
        draft: draftOf(letterOf({ ...row, what: null }, SIGNER)),
        onSaved: () => {},
        onCancel: () => {},
      }),
    );
    expect(drafted).toContain("Subject: Proposal for Acme Corp: Website rebuild");
    expect(drafted).toContain("TBD: the scope.");
    expect(drafted).toContain("What will be built\nTBD.");
    expect(drafted).toContain(`\n\n${SIGNER}`);
    const written = "Subject: the email Ada edited";
    const saved = renderToStaticMarkup(
      createElement(ProposalForm, { draft: draftOf(written), onSaved: () => {}, onCancel: () => {} }),
    );
    expect(saved).toContain(written);
    expect(saved).not.toContain("Subject: Proposal for Acme Corp");
  });
});

describe("hover tooltips on the Proposals page", () => {
  const html = () => {
    api.data = {
      "/api/proposals": {
        proposals: [{ ...row, status: "pending", notes: "A long note about the scope" }],
        pipeline: [],
        kept: "proposals.json",
        checks: {
          p1: [
            { name: "what", state: "passed", reason: "What: A website" },
            { name: "budget", state: "flagged", reason: "Budget: Not sure yet, so ask" },
            { name: "live_by", state: "missing", reason: "Live by: not stated" },
          ],
        },
      },
    };
    return renderToStaticMarkup(createElement(SideProvider, { side: "mac" }, createElement(ProposalsPage)));
  };

  it("shows the checks on hover grouped missing, flagged, passed, with no click needed", () => {
    const page = html();
    expect(page).not.toContain("aria-expanded");
    expect(page).toContain('data-tip-title="The four checks: 1 flag, 1 missing"');
    const raw = page.match(/data-tip-groups="([^"]*)"/)?.[1].replaceAll("&quot;", '"');
    const groups = JSON.parse(raw || "[]") as { title: string; tone: string; items: [string, string][] }[];
    expect(groups.map((g) => [g.title, g.tone])).toEqual([
      ["Missing", "missing"],
      ["Flagged", "flagged"],
      ["Passed", "passed"],
    ]);
    expect(groups[0].items[0]).toEqual(["Live by: not stated", "Ask: When do you need it live?"]);
    expect(groups[1].items[0][0]).toBe("Budget: Not sure yet, so ask");
    expect(groups[2].items[0][0]).toBe("What: A website");
  });

  it("shows Inquiry received on a card's hover, and a form field for it", () => {
    api.data = {
      "/api/proposals": {
        proposals: [{ ...row, inquiry_at: "2026-12-01" }],
        pipeline: [],
        kept: "proposals.json",
      },
    };
    const page = renderToStaticMarkup(createElement(SideProvider, { side: "mac" }, createElement(ProposalsPage)));
    expect(page).toContain('data-tip="2026-12-01"');
    expect(page).toContain('data-tip-title="Inquiry received"');
    expect(page).toContain("Inquiry received 2026-12-01");
    const form = renderToStaticMarkup(
      createElement(ProposalForm, {
        draft: { ...draftOf(""), inquiry_at: "2026-12-01" },
        onSaved: () => {},
        onCancel: () => {},
      }),
    );
    expect(form).toContain("Inquiry received");
    expect(form).toContain('value="2026-12-01"');
  });

  it("shows the whole notes on hover", () => {
    const page = html();
    expect(page).toMatch(/<span class="clamp" data-tip="A long note about the scope" data-tip-title="Notes">/);
  });
});

describe("Full email on the Proposals page (collector-private#641)", () => {
  const tableOf = (over: Partial<Proposal>) => {
    api.data = { "/api/proposals": { proposals: [{ ...row, ...over }], pipeline: [], kept: "proposals.json" } };
    return renderToStaticMarkup(createElement(SideProvider, { side: "mac" }, createElement(ProposalsPage)));
  };

  it("links the row's own saved text, and shows no link on a row with none", () => {
    const linked = tableOf({ source: "proposals/p1.md" });
    expect(linked).toContain('href="/api/proposals/source?path=proposals%2Fp1.md"');
    expect(linked).toContain("Full email");

    const bare = tableOf({ source: null });
    expect(bare).not.toContain("Full email");
    expect(bare).not.toContain("/api/proposals/source");
  });
});
