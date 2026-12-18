import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Brief } from "@/lib/briefs";

const swr = vi.hoisted(() => ({ mutate: vi.fn(), data: undefined as unknown }));
vi.mock("swr", () => ({ default: () => ({ data: swr.data }), mutate: swr.mutate }));

const { BriefPage, briefHead } = await import("@/components/briefs");

const brief = (change: Partial<Brief>): Brief & { body: string } => ({
  machine: "buildbox",
  file: "2026-11-09T003928Z-daily-portfolio-brief-930359.md",
  brief: "Daily Portfolio Brief",
  subject: "Daily Portfolio Brief - 2026-11-06",
  sent_at: "2026-11-09T00:39:28Z",
  read: true,
  archived: false,
  body: "",
  ...change,
});

const header = (change: Partial<Brief>) => {
  swr.data = { brief: brief(change) };
  const html = renderToStaticMarkup(createElement(BriefPage, { machine: "buildbox", file: brief({}).file }));
  return html.slice(html.indexOf('<span class="sub">'), html.indexOf("</span>", html.indexOf('<span class="sub">')));
};

describe("the brief page's header (collector#578)", () => {
  it("shows no machine name, on a brief the machine is stored on", () => {
    expect(header({})).not.toMatch(/buildbox/);
  });

  it("shows the date the brief's subject names, not the day it was sent", () => {
    expect(header({})).toBe('<span class="sub">2026-11-06');
  });

  it("shows the subject's date for a brief sent after midnight UTC, so it never reads as the day before", () => {
    expect(header({ subject: "Illyism Watch - 2026-11-10", sent_at: "2026-11-11T03:01:12Z" })).toBe(
      '<span class="sub">2026-11-10',
    );
  });

  it("labels the sent day, in the viewer's zone, when the subject carries no date", () => {
    const head = { subject: "Lockyer Watch - 1 to copy, 9 skipped", sent_at: "2026-12-04T03:21:08Z" };
    expect(briefHead(head, "America/New_York")).toBe("sent Dec 3");
    expect(briefHead(head, "Asia/Tokyo")).toBe("sent Dec 4");
  });

  it("never reads a date that is not on the calendar", () => {
    const head = { subject: "Illyism Watch - 2026-13-01", sent_at: "2026-12-04T03:21:08Z" };
    expect(briefHead(head, "America/New_York")).toBe("sent Dec 3");
  });

  it("shows nothing, rather than a guess, for a brief with no subject date and no send time", () => {
    expect(briefHead({ subject: "Northwind trial sweep purged 1 account", sent_at: null })).toBe("");
    expect(briefHead(undefined)).toBe("");
  });
});
