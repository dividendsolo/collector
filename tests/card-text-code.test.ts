import { describe, expect, it } from "vitest";
import { cardText, sentences } from "@/lib/server/text";

const body = [
  "**The owner:** read the new privacy line and reply approved.",
  "",
  "## What",
  "",
  "In `proxy.ts`, one non-blocking send per request, never awaited before the response:",
  "",
  "```ts",
  "event.waitUntil(",
  '  fetch("https://analytics.dividendsolo.com/api/requests", {',
  '    headers: { "content-type": "application/json" },',
  '    body: JSON.stringify({ requests: [ { host: "dividendsolo.com", method: request.method } ] }),',
  "  }).catch(() => {}),",
  ");",
  "```",
  "",
  "- **The address is `cf-connecting-ip`.** Cloudflare sets it.",
].join("\n");

describe("a card's hover never shows the code inside a fenced block (dividend-solo#355, 2026-12-07)", () => {
  it("drops every line between the fences, not only the fence lines", () => {
    const text = cardText(body);
    expect(text).toBe(
      "In proxy.ts, one non-blocking send per request, never awaited before the response: The address is cf-connecting-ip. Cloudflare sets it.",
    );
    for (const bit of ["JSON.stringify", "content-type", "waitUntil", "catch"]) expect(text).not.toContain(bit);
  });

  it("drops a fenced block in sentences too, with ~~~ fences and indented fences", () => {
    const said = sentences(["Before it.", "  ~~~", "  const x = 1;", "  ~~~", "After it."].join("\n"));
    expect(said).toEqual(["Before it.", "After it."]);
  });
});
