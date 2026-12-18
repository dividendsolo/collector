import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RepoCard } from "@/components/repo-mark";

describe("a repo with no card number", () => {
  it("shows its favicon alone, with the name only in the hover", () => {
    const html = renderToStaticMarkup(createElement(RepoCard, { repo: "example-org/beacon", number: null }));
    expect(html).toContain('data-tip-title="beacon"');
    expect(html.replace(/<[^>]+>/g, "")).toBe("");
  });
});
