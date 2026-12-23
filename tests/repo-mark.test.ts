import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { isPublicRepo } from "@/lib/repo-icon";

const state = vi.hoisted(() => ({ public: [] as string[] }));

vi.mock("@/components/data", () => ({ useLive: () => ({ state: { public_repos: state.public } }) }));

const { RepoCard, RepoLetter, RepoMark } = await import("@/components/repo-mark");

const mark = (repo: string, publicRepos: string[] = []) => {
  state.public = publicRepos;
  return renderToStaticMarkup(createElement(RepoMark, { repo }));
};

describe("which repo is public", () => {
  it("reads the public repo names the page carries, short name or owner and name", () => {
    expect(isPublicRepo("skillz", ["skillz"])).toBe(true);
    expect(isPublicRepo("example-org/skillz", ["skillz"])).toBe(true);
  });

  it("leaves a private repo, an unknown repo and a list that was not read alone", () => {
    expect(isPublicRepo("field-log", ["skillz"])).toBe(false);
    expect(isPublicRepo("skillz", [])).toBe(false);
    expect(isPublicRepo("skillz", undefined)).toBe(false);
  });
});

describe("the mark itself", () => {
  it("draws the GitHub mark for a public repo, not its own favicon", () => {
    const html = mark("example-org/skillz", ["skillz"]);
    expect(html).toContain('class="repo-mark github"');
    expect(html).toContain('data-tip-title="skillz"');
    expect(html).not.toContain("/api/repo-icon/skillz");
  });

  it("keeps a private repo's own icon, which two repos can share, and names the repo on hover", () => {
    const html = mark("example-org/field-log", ["skillz"]);
    expect(html).toContain('class="repo-mark"');
    expect(html).toContain("/api/repo-icon/field-log");
    expect(html).toContain('data-tip-title="field-log"');
    expect(html).not.toContain("repo-mark github");
  });

  it("names the repo on the one letter a repo with no icon falls back to", () => {
    const html = renderToStaticMarkup(createElement(RepoLetter, { repo: "example-org/pointy" }));
    expect(html).toContain('class="repo-mark initial"');
    expect(html).toContain('data-tip-title="pointy"');
    expect(html.replace(/<[^>]+>/g, "")).toBe("P");
  });

  it("shows a favicon and number without spelling the repo, and keeps repo#number as its accessible name", () => {
    const html = renderToStaticMarkup(createElement(RepoCard, { repo: "example-org/field-log", number: 1234 }));
    expect(html).toContain('class="repo-mark"');
    expect(html).toContain('aria-label="example-org/field-log#1234"');
    expect(html).toContain('href="#/card/field-log/1234"');
    expect(html.replace(/<[^>]+>/g, "")).toBe("#1234");
  });

  it("spells the repo when it has no favicon", () => {
    const html = renderToStaticMarkup(createElement(RepoCard, { repo: "example-org/pointy", number: 70 }));
    expect(html).toContain('<span class="repo-name">pointy</span>');
    expect(html).toContain('aria-label="example-org/pointy#70"');
    expect(html.replace(/<[^>]+>/g, "")).toBe("pointy#70");
  });

  it("falls back to the repo's name when its favicon fails to load", () => {
    const html = renderToStaticMarkup(createElement(RepoMark, { repo: "example-org/field-log", missing: true }));
    expect(html).toContain('<span class="repo-name">field-log</span>');
    expect(html).not.toContain("<img");
  });
});
