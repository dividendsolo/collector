import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { InboxMessage } from "@/lib/inbox";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

vi.mock("swr", () => ({ default: () => ({ data: undefined }), mutate: vi.fn() }));

const { InboxRow, InboxPage } = await import("@/components/inbox");

const css = PAGE_CSS;

const rule = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("\n  }", at));
};

const row = (over: Partial<InboxMessage> = {}): InboxMessage => ({
  machine: "workmac",
  id: "signal:1",
  source: "deploy-watch",
  to: "owner",
  text: "deployed situation 4f2a1c",
  href: null,
  at: 1_763_000_000,
  handled: false,
  by: null,
  note: null,
  handledAt: null,
  lease: null,
  ...over,
});

describe("the Handled and Agent messages sections open as one change (collector#151)", () => {
  it("fades the revealed rows in from no opacity over 200ms on the page's strong ease-out", () => {
    const fade = rule("table.inbox tr.inbox-revealed");
    expect(fade).toContain(`transition: opacity ${ref(MOTION.glide)} ${ref(MOTION.easeOut)}`);
    expect(fade).toMatch(/@starting-style \{\s*opacity: 0;/);
    expect(fade).not.toMatch(/delay/);
  });

  it("marks only rows past the reveal for the fade", () => {
    expect(renderToStaticMarkup(createElement(InboxRow, { m: row(), revealed: true }))).toMatch(
      /<tr class="row unread inbox-revealed"[^>]*>/,
    );
    expect(renderToStaticMarkup(createElement(InboxRow, { m: row() }))).not.toContain("inbox-revealed");
  });

  it("does not mark the Agent messages rows on page load", () => {
    const html = renderToStaticMarkup(createElement(InboxPage));
    expect(html).not.toContain("inbox-revealed");
  });
});
