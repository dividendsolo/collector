import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { InboxMessage } from "@/lib/inbox";
import { PAGE_CSS } from "./page-css";

vi.mock("swr", () => ({ default: () => ({ data: undefined }), mutate: vi.fn() }));

const { InboxRow } = await import("@/components/inbox");

const css = PAGE_CSS;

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

const draw = (over: Partial<InboxMessage> = {}) => renderToStaticMarkup(createElement(InboxRow, { m: row(over) }));

describe("a leased row on the Inbox page (collector#360)", () => {
  const html = draw({ lease: { agent: "build-1", until: 1_763_001_800 } });

  it("says which agent holds the row", () => {
    expect(html).toMatch(/being handled by build-1/);
    expect(html).not.toMatch(/<span class="sub inbox-sub analytics-sub pages-sub roast-sub running-sub services-sub waiting-sub">handled by/);
  });

  it("turns its Handled button off, so the owner and an agent never both act on one row", () => {
    expect(html).toMatch(/<button class="btn inbox-btn ghost" type="button" disabled=""/);
    expect(html).toMatch(/>Handled<\/button>/);
  });

  it("keeps the line inside the message cell, the cell the phone keeps too", () => {
    expect(html).toMatch(
      /<td class="wide inbox-wide">deployed situation 4f2a1c<span class="sub inbox-sub analytics-sub pages-sub roast-sub running-sub services-sub waiting-sub">being handled by build-1<\/span><\/td>/,
    );
  });

  it("shows the message itself, unhandled and undimmed, while the lease holds", () => {
    expect(html).toMatch(/<tr class="row unread">/);
  });
});

describe("a handled row on the Inbox page (collector#360)", () => {
  const done = { handled: true, by: "build-1", note: "deployed situation 4f2a1c", handledAt: 1_763_000_600 };

  it("names who handled it, with the note", () => {
    expect(draw(done)).toMatch(/handled by build-1: deployed situation 4f2a1c/);
  });

  it("names who handled it and nothing more when there is no note", () => {
    expect(draw({ handled: true, by: "the owner", handledAt: 1_763_000_600 })).toMatch(
      /<span class="sub inbox-sub analytics-sub pages-sub roast-sub running-sub services-sub waiting-sub">handled by the owner<\/span>/,
    );
  });

  it("draws it as a handled row, with Undo live", () => {
    const html = draw(done);
    expect(html).toMatch(/<tr class="row handled">/);
    expect(html).toMatch(/>Undo<\/button>/);
    expect(html).not.toMatch(/disabled/);
  });

  it("says nothing about an agent on a plain unhandled row", () => {
    const html = draw();
    expect(html).not.toMatch(/being handled by/);
    expect(html).not.toMatch(/handled by/);
    expect(html).not.toMatch(/disabled/);
  });
});

describe("the agent line at 1440 and at 425 (collector#360)", () => {
  const panelRule = css.match(/^ {2}\.inbox-panel,[\s\S]*?\{[^}]*\}/m)?.[0] ?? "";

  it("sits on its own line under the message, at every width", () => {
    expect(css).toMatch(/table\.inbox tr\.row td\.wide \.inbox-sub \{\s*display: block;/);
  });

  it("keeps the panel's own text size, so it reads on the phone too", () => {
    expect(panelRule).toContain(".inbox-panel .inbox-sub,");
    expect(panelRule).toMatch(/font-size: 16px/);
  });
});

describe("a message on a card on the Inbox page (collector#551)", () => {
  const card = (over: Partial<InboxMessage> = {}) =>
    row({
      machine: "card",
      id: "collector#551/10110",
      source: "collector-builder",
      to: "operator",
      text: "[TEST] where is the branch?",
      href: "#/card/example-org/collector/551",
      replyTo: null,
      ...over,
    });

  it("shows its sender and its recipient, and links to the card it lives on", () => {
    const html = draw(card());
    expect(html).toMatch(/<td class="from" title="collector-builder">collector-builder<\/td>/);
    expect(html).toMatch(/<td class="to" title="operator">operator<\/td>/);
    expect(html).toMatch(/<a class="plain projects-plain running-plain services-plain" href="#\/card\/example-org\/collector\/551">/);
  });

  it("shows the message it answers", () => {
    expect(draw(card({ replyTo: "collector#551/9" }))).toMatch(/<span class="sub inbox-sub analytics-sub pages-sub roast-sub running-sub services-sub waiting-sub">answers collector#551\/9<\/span>/);
  });

  it("has no Handled button, since the recipient's message-read comment takes it off the queue", () => {
    const html = draw(card());
    expect(html).not.toMatch(/<button/);
    expect(html).toMatch(/<td class="actions inbox-actions"><\/td>/);
  });

  it("names who read it, and the note", () => {
    expect(draw(card({ handled: true, by: "operator", note: "answered on the card" }))).toMatch(
      /read by operator: answered on the card/,
    );
  });
});

describe("the five columns fit the panel at 1440 (collector#551)", () => {
  it("lays the table out to the panel's width, so a long message wraps instead of widening it", () => {
    expect(css).toMatch(/^ {2}table\.inbox \{[^}]*table-layout: fixed;[^}]*width: 100%;/m);
    expect(css).toMatch(/^ {2}table\.inbox td\.inbox-wide \{[^}]*overflow-wrap: anywhere;/m);
  });

  it("cuts a long sender or recipient short, and the cell's title holds the whole name", () => {
    expect(css).toMatch(
      /^ {2}table\.inbox td\.from,\n {2}table\.inbox td\.to \{[^}]*white-space: nowrap;[^}]*text-overflow: ellipsis;/m,
    );
    const html = draw(row({ source: "situation-builder", to: "operator" }));
    expect(html).toMatch(/<td class="from" title="situation-builder">/);
    expect(html).toMatch(/<td class="to" title="operator">/);
  });
});
