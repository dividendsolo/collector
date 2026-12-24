import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const live = vi.hoisted(() => ({ data: null as any }));
vi.mock("@/components/data", () => ({ useLive: () => live.data }));

const { JobPage } = await import("@/components/cron");

const at = new Date(2026, 11, 1, 10, 0, 0).toISOString();
const finished = new Date(2026, 11, 1, 10, 2, 0).toISOString();

const render = (runs: any[]) => {
  live.data = {
    state: {
      machines: [
        {
          name: "workmac",
          tz: "America/New_York",
          profiles: [],
          jobs: [{ id: "brief", name: "daily-brief", scheduler: "Hermes", agent: true, history: true, runs }],
        },
      ],
    },
  };
  return renderToStaticMarkup(createElement(JobPage, { machine: "workmac", id: "brief" }));
};

describe("the cron job page's 'What this run changed' block (example-project#584)", () => {
  it("renders a run's email line, with its recipient and subject", () => {
    const html = render([
      {
        at,
        finished,
        status: "completed",
        error: "",
        delivery: null,
        effects: {
          cards: [{ repo: "example-project", card: 584, action: "set" }],
          emails: [{ subject: "The brief is ready", to: "owner" }],
          commits: [{ action: "commit", what: "Show a finished run its effects" }],
          files: ["/work/outside/note.md"],
        },
      },
    ]);
    expect(html).toContain("What this run changed");
    expect(html).toContain("Emails:");
    expect(html).toContain("owner — The brief is ready");
    expect(html).toContain('aria-label="example-project#584"');
    expect(html).toContain(">#584<");
    expect(html).toContain(" set");
  });

  it("renders the empty state for a finished run that touched nothing", () => {
    const html = render([
      {
        at,
        finished,
        status: "completed",
        error: "",
        delivery: null,
        effects: { cards: [], emails: [], commits: [], files: [] },
      },
    ]);
    expect(html).toContain("No outside changes.");
  });

  it("leaves an old run before the effects field with no block", () => {
    const html = render([{ at, finished, status: "completed", error: "", delivery: null }]);
    expect(html).not.toContain("What this run changed");
    expect(html).not.toContain("No outside changes.");
  });
});
