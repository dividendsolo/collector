import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { route } from "@/components/app";
import { WeekPage } from "@/components/week";
import { isoLocal } from "@/lib/server/dates";
import { KINDS } from "@/lib/server/history";
import { mergedQuery, PRS_OPENED, privateRepos, repoMerged, weekQuery } from "@/lib/server/week";
import { dayName, finishedWeek, PRIVATE, type WeekRead, weekAlt, weekCard, weekDays } from "@/lib/week";

const api = vi.hoisted(() => ({ data: null as unknown }));

const repoRepos = vi.hoisted(() => ({ repos: [] as string[] }));

vi.mock("@/components/data", async () => {
  const actual = await vi.importActual<typeof import("@/components/data")>("@/components/data");
  return { ...actual, useApi: () => ({ data: api.data, error: undefined }) };
});

vi.mock("@/lib/server/workstats", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/workstats")>("@/lib/server/workstats");
  return { ...actual, workRepos: async () => repoRepos.repos };
});

const workPanel = readFileSync(path.join(process.cwd(), "components", "work-panel.tsx"), "utf8");

const READ: WeekRead = {
  at: 1796083200,
  key: "2026-11-23",
  login: "example-org",
  contributions: 2021,
  days: [
    { date: "2026-11-23", count: 407 },
    { date: "2026-11-24", count: 299 },
    { date: "2026-11-25", count: 724 },
    { date: "2026-11-26", count: 253 },
    { date: "2026-11-27", count: 42 },
    { date: "2026-11-28", count: 102 },
    { date: "2026-11-29", count: 194 },
  ],
  commits: 686,
  commitRepos: 20,
  prsOpened: 658,
  prsMerged: 684,
  cardsOpened: 645,
  cardsClosed: 629,
  hidden: [],
  repos: [
    {
      name: "example-org/situation",
      private: true,
      merged: 89,
      prs: ["One big pull request", "Another big pull request"],
    },
    { name: "example-org/northwind", private: true, merged: 84, prs: ["The third big pull request"] },
  ],
  error: null,
};

const WEEK = finishedWeek(new Date(2026, 10, 30, 14, 30));

describe("the week the card shows", () => {
  it("is the Monday to Sunday week that finished, whatever day it is read on", () => {
    expect(WEEK.key).toBe("2026-11-23");
    expect(finishedWeek(new Date(2026, 10, 23, 9, 0)).key).toBe("2026-11-16");
    expect(finishedWeek(new Date(2026, 10, 25, 23, 30)).key).toBe("2026-11-16");
    expect(finishedWeek(new Date(2026, 10, 29, 12, 0)).key).toBe("2026-11-16");
    expect(finishedWeek(new Date(2026, 10, 30, 0, 5)).key).toBe("2026-11-23");
  });

  it("has seven days, Monday first, across a month", () => {
    expect(weekDays("2026-11-23")).toEqual([
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-26",
      "2026-11-27",
      "2026-11-28",
      "2026-11-29",
    ]);
    expect(weekDays("2026-11-30").at(-1)).toBe("2026-12-06");
    expect(weekDays("2026-11-23").map(dayName)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  });
});

describe("the numbers on the Week in code card", () => {
  const card = weekCard(READ);

  it("carries the week's own numbers, as the reads answered them", () => {
    expect(card.key).toBe("2026-11-23");
    expect(card.range).toBe("Nov 23 – Nov 29, 2026");
    expect(card.contributions).toBe(2021);
    expect(card.commits).toBe(686);
    expect(card.commitRepos).toBe(20);
    expect(card.prsOpened).toBe(658);
    expect(card.prsMerged).toBe(684);
    expect(card.cardsOpened).toBe(645);
    expect(card.cardsClosed).toBe(629);
  });

  it("names the busiest day from the per-day counts", () => {
    expect(card.busiest).toEqual({ date: "2026-11-25", count: 724 });
    expect(dayName(card.busiest?.date as string)).toBe("Wed");
  });

  it("draws one bar per day, a day GitHub did not report as zero", () => {
    const thin = weekCard({ ...READ, days: [{ date: "2026-11-27", count: 42 }] });
    expect(thin.days).toHaveLength(7);
    expect(thin.days[0]).toEqual({ date: "2026-11-23", count: 0 });
    expect(thin.days[4]).toEqual({ date: "2026-11-27", count: 42 });
    expect(thin.busiest).toEqual({ date: "2026-11-27", count: 42 });
  });

  it("has no busiest day in a week nothing happened in", () => {
    const idle = weekCard({ ...READ, contributions: 0, days: [], commits: 0, commitRepos: 0, repos: [] });
    expect(idle.busiest).toBeNull();
    expect(idle.days.every((d) => d.count === 0)).toBe(true);
    expect(weekAlt(idle)).toContain("0 contributions. 0 commits in 0 repos");
  });

  it("shows a repo that is not public as a private project, and its name nowhere on the card", () => {
    expect(card.repos.map((r) => r.name)).toEqual([PRIVATE, PRIVATE]);
    expect(card.repos[0].merged).toBe(89);
    expect(card.repos[0].prs).toHaveLength(2);
    expect(JSON.stringify(card)).not.toContain("situation");
    expect(
      JSON.stringify(
        weekCard({
          ...READ,
          repos: [{ name: "example-org/collector", private: false, merged: 62, prs: ["A public one"] }],
        }),
      ),
    ).toContain("example-org/collector");
  });

  it("shows the next clean title when the biggest one names a hidden repo, and never rewrites a title", () => {
    const card = weekCard({
      ...READ,
      hidden: ["example-org/analytics"],
      repos: [
        {
          name: "example-org/analytics",
          private: true,
          merged: 61,
          prs: [
            "feat(#734): every Polar payment reaches our own analytics with its visitor",
            "The deploy row that reads the week",
            "A second clean title",
            "A third clean title",
          ],
        },
      ],
    });
    expect(card.repos[0].name).toBe(PRIVATE);
    expect(card.repos[0].prs).toEqual(["The deploy row that reads the week", "A second clean title"]);
    const text = JSON.stringify(card) + weekAlt(card);
    expect(text).not.toContain("the project");
    expect(text.toLowerCase()).not.toContain("analytics");
  });

  it("drops every title that names a hidden repo, a public repo's too, with separators changed", () => {
    const named = weekCard({
      ...READ,
      hidden: ["example-org/situation", "example-org/beacon", "example-org/northwind"],
      repos: [
        {
          name: "example-org/agent-stack",
          private: true,
          merged: 40,
          prs: ["Deploy Beacon from buildbox (#487)", "The deploy row"],
        },
        {
          name: "example-org/collector",
          private: false,
          merged: 30,
          prs: [
            "Situation and Beacon's Slow toasts",
            "Northwind runs on Postgres alone",
            "situation#1289: Vitest runs on both vCPUs",
            "Fix northwind_db backup",
            "Deploy BeaconWeb",
            "The week card",
          ],
        },
      ],
    });
    expect(named.repos[0].prs).toEqual(["The deploy row"]);
    expect(named.repos[1].name).toBe("example-org/collector");
    expect(named.repos[1].prs).toEqual(["The week card"]);
    const text = JSON.stringify(named) + weekAlt(named);
    expect(text).not.toMatch(/situation|rep.?sheet|zero.?phase/i);
  });

  it("shows no title line for a repo whose titles all name a hidden repo", () => {
    const named = weekCard({
      ...READ,
      hidden: ["example-org/studio"],
      repos: [
        {
          name: "example-org/studio",
          private: true,
          merged: 12,
          prs: ["Studio: the episode player", "studio.dividendsolo.com goes live"],
        },
      ],
    });
    expect(named.repos[0].name).toBe(PRIVATE);
    expect(named.repos[0].prs).toEqual([]);
    expect(JSON.stringify(named).toLowerCase()).not.toContain("studio");
  });

  it("names a hidden repo a private project even when its read says it is public", () => {
    const card = weekCard({
      ...READ,
      hidden: ["example-org/situation"],
      repos: [{ name: "example-org/situation", private: false, merged: 89, prs: ["Vitest on two vCPUs"] }],
    });
    expect(card.repos[0].name).toBe(PRIVATE);
    expect(JSON.stringify(card) + weekAlt(card)).not.toMatch(/situation/i);
  });

  it("keeps a public repo's titles as they are", () => {
    const open = weekCard({
      ...READ,
      repos: [{ name: "example-org/collector", private: false, merged: 3, prs: ["collector#359: Week in code"] }],
    });
    expect(open.repos[0].prs).toEqual(["collector#359: Week in code"]);
  });
});

describe("the Week in code page", () => {
  it("draws the card's numbers into what a reader is told, with the two buttons", () => {
    api.data = READ;
    const html = renderToStaticMarkup(createElement(WeekPage));
    expect(html).toContain("Week in code");
    expect(html).toContain("Nov 23 – Nov 29, 2026");
    expect(html).toContain("Week in code, Nov 23 – Nov 29, 2026. 2,021 contributions, busiest Wed with 724.");
    expect(html).toContain("686 commits in 20 repos. 658 PRs opened, 684 merged. 645 cards opened, 629 closed");
    expect(html).toContain("Copy image");
    expect(html).toContain("Download PNG");
    expect(html).toContain('width="1600"');
    expect(html).toContain('height="900"');
  });

  it("shows the read's own reason instead of a card of zeros", () => {
    api.data = { ...READ, error: "no answer from GitHub" };
    const html = renderToStaticMarkup(createElement(WeekPage));
    expect(html).toContain("Could not read the week: no answer from GitHub");
    expect(html).not.toContain("Copy image");
  });

  it("cancels an earlier Copied timer on every copy and clears it on unmount", () => {
    const week = readFileSync(path.join(process.cwd(), "components", "week.tsx"), "utf8");
    expect(week).toContain("const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);");
    expect(week).toContain(
      "clearTimeout(copiedTimer.current);\n      copiedTimer.current = setTimeout(() => setCopied(false), 2000);",
    );
    expect(week).toContain("useEffect(() => () => clearTimeout(copiedTimer.current), []);");
  });

  it("is a page of the Work panel's own", () => {
    expect(route("#/week").page).toBe("week");
    expect(route("#/week").lit).toBe("work");
  });

  it("has no button in the Work panel's header, only the link to all cards", () => {
    expect(workPanel).not.toContain("Week in code");
    expect(workPanel).toContain("All cards &rarr;");
    const css = readFileSync(path.join(process.cwd(), "app", "panels", "ui.css"), "utf8");
    expect(css).toMatch(/\.panel-head \.tools \{[^}]*margin-left: auto;/);
    expect(css).toMatch(/\.panel-head \.more \{[^}]*text-decoration: none;/);
  });
});

describe("the Week in code reads", () => {
  it("asks the panel's own terms, in the week's own local range", () => {
    const from = isoLocal(WEEK.from);
    const to = isoLocal(WEEK.to);
    const query = weekQuery(WEEK, ["example-org"], ["example-org/collector", "example-org/situation"]);
    for (const term of [KINDS.opened(from, to), KINDS.closed(from, to), PRS_OPENED(from, to), KINDS.merged(from, to)]) {
      expect(query).toContain(JSON.stringify(`${term} user:example-org`));
    }
    expect(query).toContain(JSON.stringify(repoMerged("example-org/situation", from, to)));
    expect(query).toContain("r0: search");
    expect(query).toContain("r1: search");
    expect(query).toContain('p1: repository(owner:"example-org", name:"situation"){ isPrivate }');
    expect(query).toContain(`from:"${from}"`);
    expect(query).toContain(`to:"${to}"`);
    expect(query).toContain("commitContributionsByRepository(maxRepositories:100)");
  });

  it("names every work repo that is not public, an unanswered one too, and every private repo committed to", () => {
    const data = {
      p0: { isPrivate: false },
      p1: { isPrivate: true },
      viewer: {
        contributionsCollection: {
          commitContributionsByRepository: [
            { repository: { nameWithOwner: "example-org/beacon", isPrivate: true } },
            { repository: { nameWithOwner: "example-org/collector", isPrivate: false } },
          ],
        },
      },
    };
    const repos = ["example-org/collector", "example-org/situation", "example-org/studio"];
    expect(privateRepos(repos, data)).toEqual(["example-org/situation", "example-org/studio", "example-org/beacon"]);
  });

  it("reads one repo's merged pull requests by size, a page at a time", () => {
    const query = mergedQuery("example-org/situation", "2026-11-23", "2026-11-29", null);
    expect(query).toContain('repository(owner:"example-org", name:"situation"){ isPrivate }');
    expect(query).toContain("nodes{ ... on PullRequest { title additions deletions } }");
    expect(query).not.toContain("after:");
    expect(mergedQuery("example-org/situation", "2026-11-23", "2026-11-29", "Y3Vyc29y")).toContain('after:"Y3Vyc29y"');
  });

  it("counts nothing at all when the config names no project, rather than all of GitHub", async () => {
    repoRepos.repos = [];
    const { GET } = await import("@/app/api/week/route");
    const body = await (await GET(new Request("http://127.0.0.1:4000/api/week"))).json();
    expect(body.error).toBe("no project repos to count");
    expect(body.prsOpened).toBe(0);
  });
});
