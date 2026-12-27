import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { RepoCards } from "@/components/analytics";
import { badConfigValues, unknownConfigKeys } from "@/lib/server/config";
import { readRepo } from "@/lib/server/github-repos";
import { PAGE_CSS } from "./page-css";

const gh = vi.hoisted(() => ({ answers: {} as Record<string, [any, string | null]> }));
vi.mock("@/lib/server/run", () => ({
  run: async (cmd: string[]) => gh.answers[cmd[2]] ?? [null, "not found"],
}));

const REPO = "acme/tool";
const answer = () => {
  gh.answers = {
    [`repos/${REPO}`]: [
      { stargazers_count: 26, forks_count: 4, subscribers_count: 2, html_url: "https://github.com/acme/tool" },
      null,
    ],
    [`repos/${REPO}/traffic/views`]: [
      { count: 118, uniques: 95, views: [{ timestamp: "2026-11-30T00:00:00Z", count: 64, uniques: 63 }] },
      null,
    ],
    [`repos/${REPO}/traffic/clones`]: [{ count: 749, uniques: 224, clones: [] }, null],
    [`repos/${REPO}/traffic/popular/referrers`]: [[{ referrer: "news.ycombinator.com", count: 38, uniques: 37 }], null],
    [`repos/${REPO}/releases?per_page=100`]: [[{ assets: [{ download_count: 5 }, { download_count: 2 }] }], null],
  };
};

describe("a GitHub repo's numbers, read through gh", () => {
  it("reads the stars, forks, watchers, 14 days of views and clones, referrers and release downloads", async () => {
    answer();
    expect(await readRepo({ repo: REPO, name: "Tool" })).toEqual({
      repo: REPO,
      name: "Tool",
      url: "https://github.com/acme/tool",
      stars: 26,
      forks: 4,
      watchers: 2,
      views: { count: 118, uniques: 95 },
      clones: { count: 749, uniques: 224 },
      daily: [{ day: "2026-11-30", views: 64, uniques: 63 }],
      referrers: [{ referrer: "news.ycombinator.com", count: 38, uniques: 37 }],
      downloads: 7,
    });
  });

  it("names the repo and keeps the counts it could read when a traffic read is refused", async () => {
    answer();
    gh.answers[`repos/${REPO}/traffic/views`] = [null, "HTTP 403: Must have push access"];
    const r = await readRepo({ repo: REPO });
    expect(r.stars).toBe(26);
    expect(r.views).toBeNull();
    expect(r.error).toBe("views: HTTP 403: Must have push access");
  });

  it("answers the error alone when the repo itself cannot be read", async () => {
    gh.answers = {};
    const r = await readRepo({ repo: REPO });
    expect(r.error).toBe("not found");
    expect(r.stars).toBeNull();
  });
});

describe("the github_repos config key", () => {
  it("is known, and a bad entry is named", () => {
    expect(unknownConfigKeys({ github_repos: [{ repo: REPO }] })).toEqual([]);
    expect(badConfigValues({ github_repos: [{ repo: REPO, name: "Tool" }] })).toEqual([]);
    expect(badConfigValues({ github_repos: [{ repo: "not a repo" }] })).toEqual([
      'github_repos[0].repo "not a repo" is not owner/name',
    ]);
  });
});

describe("a repo's card on the Analytics page", () => {
  const repo = {
    repo: REPO,
    name: "Tool",
    url: "https://github.com/acme/tool",
    stars: 26,
    forks: 4,
    watchers: 2,
    views: { count: 118, uniques: 95 },
    clones: { count: 749, uniques: 224 },
    daily: [
      { day: "2026-11-29", views: 2, uniques: 2 },
      { day: "2026-11-30", views: 64, uniques: 63 },
    ],
    referrers: [],
    downloads: 23,
  };
  const html = renderToStaticMarkup(createElement(RepoCards, { repos: [repo] }));

  it("is a card like a site's, with a GitHub mark in its corner, linking to the repo", () => {
    expect(html).toContain(
      '<a class="an-card repo" href="https://github.com/acme/tool" target="_blank" rel="noopener">',
    );
    expect(html).toMatch(/<span class="an-card-name" title="[^"]*">tool<\/span>/);
    expect(html).toMatch(/<svg class="gh-mark"[^>]*aria-label="GitHub repo"/);
  });

  it("draws the views per day, and shows unique visitors, stars, forks, unique cloners and downloads", () => {
    expect(html).toContain('class="spark-line"');
    expect(html).toContain("<strong>95</strong> visitors");
    expect(html).toContain("<strong>26</strong> stars");
    expect(html).toContain("<strong>4</strong> forks");
    expect(html).toContain("<strong>23</strong> downloads");
    expect(html).toContain("<strong>224</strong> cloners");
  });

  it("says one download, not one downloads", () => {
    const one = renderToStaticMarkup(createElement(RepoCards, { repos: [{ ...repo, downloads: 1 }] }));
    expect(one).toContain("<strong>1</strong> download");
    expect(one).not.toContain("1</strong> downloads");
  });

  it("leaves downloads off a card when there are none", () => {
    for (const downloads of [null, 0])
      expect(renderToStaticMarkup(createElement(RepoCards, { repos: [{ ...repo, downloads }] }))).not.toMatch(
        /<\/strong> downloads?\b/,
      );
  });

  it("leaves the time window off the card, and still says why a repo did not read", () => {
    expect(html).not.toContain("last 14 days");
    const failed = renderToStaticMarkup(createElement(RepoCards, { repos: [{ ...repo, error: "no answer" }] }));
    expect(failed).toContain('<span class="an-card-hint">no answer</span>');
  });

  it("places the mark in the card's top right corner", () => {
    const css = PAGE_CSS;
    expect(css).toMatch(/\.an-card \.gh-mark \{[^}]*position: absolute;[^}]*top: 14px;[^}]*right: 16px;/);
    expect(css).toMatch(/\.an-card \{[^}]*position: relative;/);
  });
});
