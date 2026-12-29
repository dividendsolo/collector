import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "@/components/markdown";

const draw = (text: string) => renderToStaticMarkup(createElement(Markdown, { text }));

describe("a brief's reply links are buttons (the owner, 2026-12-02)", () => {
  it("draws 'Reply on X' as a primary button", () => {
    const html = draw("1. lead\n   Post it:     [Reply on X](https://x.com/intent/tweet?in_reply_to=1&text=hi)");
    expect(html).toMatch(
      /<a [^>]*class="btn primary markdown-btn"[^>]*href="https:\/\/x\.com\/intent\/tweet\?in_reply_to=1&amp;text=hi"/,
    );
    expect(html).toContain(">Reply on X</a>");
  });

  it("draws a numbered roast reply as the same button", () => {
    for (const label of ["Reply with 2nd roast", "Reply with 3rd roast", "Reply with 11th roast"]) {
      const html = draw(`[${label}](https://x.com/intent/tweet?in_reply_to=1&text=hi)`);
      expect(html).toMatch(/<a [^>]*class="btn primary markdown-btn"[^>]*data-open-x="true"/);
      expect(html).toContain(`>${label}</a>`);
    }
    expect(draw("[Reply with care](https://example.com)")).not.toMatch(/class="btn|data-open-x/);
  });

  it("draws 'Open the post' as a plain button", () => {
    const html = draw("1. lead\n   Post it:     [Open the post](https://x.com/a/status/2)");
    expect(html).toMatch(/<a [^>]*class="btn markdown-btn"[^>]*href="https:\/\/x\.com\/a\/status\/2"/);
  });

  it("leaves every other link a link", () => {
    expect(draw("[the roast](https://quarry.dividendsolo.com/r/x)")).not.toMatch(/class="btn/);
  });
});
describe("Reply on X on the Mac opens through the Mac's open (the owner, 2026-12-02)", () => {
  it("marks the reply button so the page sends it to /api/open-x", () => {
    const html = draw("1. lead\n   Post it:     [Reply on X](https://x.com/intent/tweet?in_reply_to=1&text=hi)");
    expect(html).toMatch(/<a [^>]*data-open-x="true"/);
    expect(draw("[Open the post](https://x.com/a/status/2)")).not.toContain("data-open-x");
  });
});
