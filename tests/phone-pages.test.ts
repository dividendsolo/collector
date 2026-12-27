import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SideProvider } from "@/components/side";
import { checksOf, DEFAULT_CHECK_RULES } from "@/lib/proposal-checks";

const api = vi.hoisted(() => ({ data: {} as Record<string, any> }));

vi.mock("@/components/data", async () => {
  const actual = await vi.importActual<typeof import("@/components/data")>("@/components/data");
  return {
    ...actual,
    useApi: (key: string) => ({ data: api.data[key], mutate: async () => {} }),
  };
});

const { ProjectsPage } = await import("@/components/projects");
const { ProposalsPage } = await import("@/components/proposals");

const rules = { ...DEFAULT_CHECK_RULES, minimumBudget: 2_000 };

api.data = {
  "/api/projects": {
    at: 0,
    projects: [
      {
        repo: "example-org/situation",
        name: "situation",
        title: "Situation",
        url: "",
        live: "https://situation.example",
      },
    ],
  },
  "/api/services": [],
  "/api/proposals": {
    proposals: [
      {
        id: "p1",
        client: "Acme",
        title: "Site rebuild",
        amount: 1000,
        currency: "USD",
        status: "pending",
        sent_at: null,
        decided_at: null,
        inquiry_at: null,
        notes: "",
      },
      {
        id: "p2",
        client: "Northwind",
        title: "Storefront",
        amount: 4000,
        currency: "USD",
        status: "draft",
        sent_at: null,
        decided_at: null,
        inquiry_at: null,
        notes: "",
      },
    ],
    pipeline: [],
    checks: {
      p1: checksOf({ what: null, budget: "under-1k", decides: "me", live_by: null }, rules, "2026-12-15"),
    },
  },
};

const draw = (page: () => any, side: "mac" | "phone") =>
  renderToStaticMarkup(createElement(SideProvider, { side }, createElement(page)));

describe("the Projects page", () => {
  it("draws Choose repos on the Mac", () => {
    expect(draw(ProjectsPage, "mac")).toContain("Choose repos");
  });

  it("reads the projects on the phone, with no Choose repos", () => {
    const html = draw(ProjectsPage, "phone");
    expect(html).toContain("Situation");
    expect(html).not.toContain("Choose repos");
  });
});

describe("the Proposals page", () => {
  const WRITES = [
    "Add proposal",
    'aria-label="Approve ',
    'aria-label="Reject ',
    'aria-label="Edit ',
    'aria-label="Delete ',
  ];

  it("draws Add proposal, Approve, Reject, Edit and Delete on the Mac", () => {
    const html = draw(ProposalsPage, "mac");
    for (const text of WRITES) expect(html, text).toContain(text);
  });

  it("reads the proposals on the phone, with none of the writes", () => {
    const html = draw(ProposalsPage, "phone");
    expect(html).toContain("Site rebuild");
    for (const text of WRITES) expect(html, text).not.toContain(text);
  });

  it("draws the two decisions only on a pending row", () => {
    const pending = api.data["/api/proposals"];
    api.data["/api/proposals"] = {
      ...pending,
      proposals: pending.proposals.map((p: any) => ({ ...p, status: "approved" })),
    };
    const html = draw(ProposalsPage, "mac");
    api.data["/api/proposals"] = pending;
    expect(html).toContain('aria-label="Edit ');
    expect(html).not.toContain('aria-label="Approve ');
    expect(html).not.toContain('aria-label="Reject ');
  });

  it("wears the checks badge on the row, and asks why in its own label", () => {
    const html = draw(ProposalsPage, "phone");
    expect(html).toContain("1 flag, 2 missing");
    expect(html).toContain("The four checks on Site rebuild: 1 flag, 2 missing");
    expect(html).not.toContain("aria-expanded");
  });

  it("shows no verdict on a row the read sent no checks for, rather than calling it Qualified", () => {
    const html = draw(ProposalsPage, "phone");
    expect(html.match(/The four checks on /g)).toHaveLength(1);
    expect(html).not.toContain("Qualified");
  });
});
