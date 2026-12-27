import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { InboxMessage } from "@/lib/inbox";
import { TRANSITION } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

vi.mock("swr", () => ({ default: () => ({ data: undefined }), mutate: vi.fn() }));

const { InboxRow } = await import("@/components/inbox");

const src = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
const inbox = src("components/inbox.tsx");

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

describe("an inbox row Handled or Undone (collector#149)", () => {
  it("changes the inbox inside the browser's transition, so the rows below glide instead of jumping", () => {
    expect(inbox).toMatch(/transitionOut\(\(\) => \{\s*mutate\("\/api\/inbox", d, \{ revalidate: false \}\);\s*\}\);/);
  });

  it("gives each row a transition name of its own, so the browser pairs it with where it moves to", () => {
    const html = renderToStaticMarkup(createElement(InboxRow, { m: row() }));
    expect(html).toMatch(/style="view-transition-name:inbox-workmac_2fsignal_3a1-0"/);
  });

  it("names the empty state too, so 'Nothing unhandled.' fades in during the same transition", () => {
    expect(inbox).toMatch(/<tr style=\{\{ viewTransitionName: "inbox-empty" \}\}>/);
  });
});

describe("the view transition an inbox row leaves through", () => {
  it("stays inside the panel's scroll box, under its column heads", () => {
    const box = PAGE_CSS.slice(PAGE_CSS.indexOf(".inbox-panel .wrap {"));
    expect(box.slice(0, box.indexOf("}")).replace(/\s+/g, " ")).toContain(
      `view-transition-name: ${`var(${TRANSITION.inboxRows.css})`}; view-transition-group: contain;`,
    );
    const head = PAGE_CSS.slice(PAGE_CSS.indexOf(".inbox-panel thead {"));
    const rule = head.slice(0, head.indexOf("}")).replace(/\s+/g, " ");
    expect(rule).toContain(`view-transition-name: ${`var(${TRANSITION.inboxHead.css})`};`);
    expect(rule).toMatch(/position: relative;/);
    expect(Number((rule.match(/z-index: (\d+);/) || [])[1] ?? 0)).toBeGreaterThan(0);
    expect(PAGE_CSS).toContain(`::view-transition-group(${TRANSITION.inboxRows.value}) {`);
    expect(PAGE_CSS).toContain(`::view-transition-group(${TRANSITION.inboxHead.value}) {`);
  });
});
