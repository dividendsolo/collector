import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ProjectsPage } from "@/components/projects";
import { dayText } from "@/lib/format";

const rows = (list: unknown[]) => {
  (globalThis as { projectRows?: unknown[] }).projectRows = list;
  return renderToStaticMarkup(createElement(ProjectsPage));
};

const row = (repo: string, stage?: unknown) => ({
  repo,
  name: repo.split("/")[1],
  url: `https://github.com/${repo}`,
  title: repo.split("/")[1],
  live: "",
  homepage: "",
  private: false,
  archived: false,
  hosting: "Vercel",
  ...(stage === undefined ? {} : { stage }),
});

vi.mock("@/components/data", () => ({
  useApi: (url: string) =>
    url === "/api/projects"
      ? { data: { at: 0, projects: (globalThis as { projectRows?: unknown[] }).projectRows } }
      : { data: [] },
  useLive: () => ({ tick: () => {} }),
}));

const cell = (html: string) => html.slice(html.lastIndexOf("<td>")).replace(/<[^>]*>/g, "");

describe("the Projects page shows each project's ladder stage (collector#363)", () => {
  it("draws the ladder name, the customer count and the date the count was true", () => {
    const html = rows([row("acme/app", { name: "first-100", customers: 3, as_of: "2026-11-30" })]);
    expect(cell(html)).toContain("first-100");
    expect(cell(html)).toContain("3 customers");
    expect(cell(html)).toContain("as of Nov 30");
  });

  it("draws a cold marker with its own date, for a stage that carries one", () => {
    const html = rows([row("acme/app", { name: "shelf", cold: "2026-11-16" })]);
    expect(cell(html)).toContain("cold since Nov 16");
    expect(cell(html)).not.toContain("as of");
  });

  it("says one customer, not one customers", () => {
    const html = rows([row("acme/app", { name: "first-100", customers: 1, as_of: "2026-11-30" })]);
    expect(cell(html)).toContain("1 customer ·");
  });

  it("shows a ladder name alone when the stage carries no count", () => {
    const html = rows([row("acme/app", { name: "sustain" })]);
    expect(cell(html)).toContain("sustain");
    expect(cell(html)).not.toContain("customers");
  });

  it("shows nothing for a project with no stage, as before", () => {
    for (const noStage of [row("acme/app"), row("acme/app", "first-100")]) {
      const html = rows([noStage]);
      expect(cell(html)).not.toContain("first-100");
      expect(cell(html)).not.toContain("cold");
    }
  });

  it("names a day with its year only when it is not this year", () => {
    const now = new Date("2026-12-01T12:00:00");
    expect(dayText("2026-11-30", now)).toBe("Nov 30");
    expect(dayText("2025-11-16", now)).toBe("Nov 16, 2025");
  });
});
