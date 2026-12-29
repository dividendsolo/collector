import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { repoIconUrl, repoInitial } from "@/lib/repo-icon";
import { emojiSvg, repoIconEmoji, repoIconFile } from "@/lib/server/repo-icon";
import { PAGE_CSS } from "./page-css";

const clone = (files: string[]) => {
  const root = mkdtempSync(path.join(tmpdir(), "repo-icon-"));
  for (const file of files) {
    mkdirSync(path.dirname(path.join(root, "app", file)), { recursive: true });
    writeFileSync(path.join(root, "app", file), "x");
  }
  return root;
};

describe("repoIconFile, the favicon a repo's clone ships", () => {
  it("finds a Next.js app icon", () => {
    const root = clone(["app/icon.svg"]);
    expect(repoIconFile(root, "app")).toBe(path.join(root, "app", "app/icon.svg"));
  });

  it("prefers an svg to an ico, since it stays sharp at any size", () => {
    const root = clone(["app/favicon.ico", "app/icon.svg"]);
    expect(repoIconFile(root, "app")).toBe(path.join(root, "app", "app/icon.svg"));
  });

  it("finds a favicon under public and under web/public", () => {
    expect(repoIconFile(clone(["public/favicon.ico"]), "app")).toMatch(/public\/favicon\.ico$/);
    expect(repoIconFile(clone(["web/public/icon.png"]), "app")).toMatch(/web\/public\/icon\.png$/);
  });

  it("finds a favicon at the repo root, where a site serves it", () => {
    const logo = clone(["logo.png"]);
    expect(repoIconFile(logo, "app")).toBe(path.join(logo, "app", "logo.png"));
    const favicon = clone(["favicon.png"]);
    expect(repoIconFile(favicon, "app")).toBe(path.join(favicon, "app", "favicon.png"));
  });

  it("answers null for a repo with no favicon", () => {
    expect(repoIconFile(clone(["README.md"]), "app")).toBeNull();
  });

  it("answers null for a repo name that leaves the code folder", () => {
    const root = clone(["app/icon.svg"]);
    expect(repoIconFile(root, "../etc")).toBeNull();
    expect(repoIconFile(root, "a/b")).toBeNull();
  });
});

describe("the repo's mark in the browser", () => {
  it("asks for the short repo name", () => {
    expect(repoIconUrl("example-org/northwind")).toMatch(/^\/api\/repo-icon\/northwind(\?|$)/);
    expect(repoIconUrl("northwind")).toMatch(/^\/api\/repo-icon\/northwind(\?|$)/);
  });

  it("falls back to the repo's first letter", () => {
    expect(repoInitial("example-org/agent-stack")).toBe("A");
  });
});

describe("the Running and Current work tables mark each card with its repo's favicon", () => {
  const { readFileSync } = require("node:fs") as typeof import("node:fs");
  const src = readFileSync(path.join(process.cwd(), "components", "running.tsx"), "utf8");

  it("has no Repo column: the favicon in the Card column names the repo", () => {
    expect(src).not.toMatch(/<th>Repo<\/th>/);
  });

  it("draws the repo's mark before the card number in both tables", () => {
    expect([...src.matchAll(/<RepoCard\b/g)].length).toBe(2);
  });

  it("keeps every empty row as wide as the table, now seven columns", () => {
    expect(src).not.toMatch(/colSpan=\{8\}|cols=\{8\}/);
  });
});

describe("the Waiting on you table marks each card with its repo's favicon", () => {
  const { readFileSync } = require("node:fs") as typeof import("node:fs");
  const src = readFileSync(path.join(process.cwd(), "components", "waiting.tsx"), "utf8");
  const waiting = src;

  it("draws the repo's mark before the card in the Ticket column", () => {
    expect(waiting).toMatch(/<RepoCard\b[^>]*repo=\{fullRepo\(t\)\}/);
  });

  it("shows the favicon and the number only, with no repo name (the owner, 2026-12-04: favicons only)", () => {
    expect(waiting).toMatch(/<RepoCard repo=\{fullRepo\(t\)\} number=\{t\.number\} \/>/);
  });
});

describe("a project whose icon is an emoji the config sets, not a file", () => {
  const cfg = { projects: { "acme/widgets": { emoji: "🔥" } } } as never;

  it("reads the emoji from the project's own entry, by its short name or the whole one", () => {
    expect(repoIconEmoji("widgets", cfg)).toBe("🔥");
    expect(repoIconEmoji("acme/widgets", cfg)).toBe("🔥");
  });

  it("has no emoji for a repo the config says nothing about, or one with no projects", () => {
    expect(repoIconEmoji("other", cfg)).toBeNull();
    expect(repoIconEmoji("widgets", {} as never)).toBeNull();
    expect(repoIconEmoji("widgets", { projects: ["acme/widgets"] } as never)).toBeNull();
  });

  it("draws the emoji as an svg image", () => {
    expect(emojiSvg("🔥")).toMatch(/^<svg [^>]*viewBox="0 0 100 100"[^>]*>.*🔥.*<\/svg>$/);
  });
});

describe("GET /api/repo-icon/<repo>, how long a browser keeps the icon", () => {
  it("keeps the browser from storing the icon, so a changed icon shows on the next reload", async () => {
    const { GET } = await import("@/app/api/repo-icon/[repo]/route");
    const res = await GET(new Request("http://localhost/api/repo-icon/quarry"), {
      params: Promise.resolve({ repo: "quarry" }),
    });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("the card link inside a RepoCard, which the hover card reads", () => {
  it("gives the hover card the short repo name, which /api/card accepts", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { RepoCard } = await import("@/components/repo-mark");
    const html = renderToStaticMarkup(createElement(RepoCard, { repo: "example-org/agent-stack", number: 666 }));
    expect(html).toContain('data-repo="agent-stack"');
    expect(html).toContain('href="#/card/agent-stack/666"');
  });
});

describe("the hover card's title, which covers the row's favicon", () => {
  it("puts the repo's favicon before a card's title", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { TipTitle } = await import("@/components/card-tip");
    const html = renderToStaticMarkup(createElement(TipTitle, { title: "Fix it", repo: "agent-stack" }));
    expect(html).toContain('class="repo-mark analytics-repo-mark card-tip-repo-mark running-repo-mark"');
    expect(html).toContain('src="/api/repo-icon/agent-stack?v=2"');
    expect(html.indexOf("repo-mark")).toBeLessThan(html.indexOf("Fix it"));
    expect(html).toContain("Fix it");
  });

  it("shows a plain title for a tip that is not a card", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { TipTitle } = await import("@/components/card-tip");
    const html = renderToStaticMarkup(createElement(TipTitle, { title: "Running now" }));
    expect(html).toContain("Running now");
    expect(html).not.toContain("repo-mark");
  });

  it("is what the hover card draws its title with, and it remembers the card's repo", () => {
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const src = readFileSync(path.join(process.cwd(), "components", "card-tip.tsx"), "utf8");
    expect(src).toMatch(/<TipTitle\s+title=\{body\.card\.title\}\s+repo=\{body\.repo\}\s+status=\{status\}/);
    expect(src).toMatch(/repo: el\.dataset\.repo/);
  });
});

describe("the favicon inside a line of text", () => {
  const css = PAGE_CSS;
  const rule = (selector: string) => {
    const at = css.indexOf(`  ${selector} {`);
    expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
    return css.slice(at, css.indexOf("}", at));
  };

  it("keeps a card's mark and number on one line", () => {
    expect(rule(".repo-card")).toMatch(/white-space:\s*nowrap/);
  });

  it("centres the mark against the number beside it, so the two never sit at different heights", () => {
    expect(rule(".repo-card")).toMatch(/display:\s*inline-flex/);
    expect(rule(".repo-card")).toMatch(/align-items:\s*center/);
  });
});
