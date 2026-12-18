import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { InboxMessage } from "@/lib/inbox";

const row = (over: Partial<InboxMessage>): InboxMessage => ({
  machine: "workmac",
  id: "signal:1",
  source: "deploy-watch",
  to: "owner",
  text: "",
  href: null,
  at: 1_763_000_000,
  handled: false,
  by: null,
  note: null,
  handledAt: null,
  lease: null,
  ...over,
});

const data = {
  at: 1_763_000_100,
  rows: [
    row({ id: "signal:1", to: "owner", text: "deploy failed situation 4f2a1c" }),
    row({ id: "signal:2", to: "build-1", text: "rebase agent/577 on main" }),
  ],
  messages: [],
  unhandled: 1,
};

vi.mock("swr", () => ({ default: () => ({ data }), mutate: vi.fn() }));

const { InboxPage } = await import("@/components/inbox");

const html = renderToStaticMarkup(createElement(InboxPage));
const [head, agents = ""] = html.split("Agent messages");

describe("a machine row to a lane on the Inbox page (collector#577)", () => {
  it("lists only the owner's row under the head", () => {
    expect(head).toMatch(/deploy failed situation 4f2a1c/);
    expect(head).not.toMatch(/rebase agent\/577 on main/);
  });

  it("puts the lane's row under Agent messages", () => {
    expect(agents).toMatch(/rebase agent\/577 on main/);
    expect(agents).not.toMatch(/deploy failed situation 4f2a1c/);
  });

  it("keeps its Handled button, since its read state lives in inbox.json", () => {
    expect(agents).toMatch(/>Handled<\/button>/);
  });
});

describe("the Inbox page with only lane rows unhandled (collector#577)", () => {
  it("says nothing is unhandled", () => {
    data.rows = [row({ id: "signal:3", to: "deploy-watch", text: "deployed situation 4f2a1c" })];
    data.unhandled = 0;
    expect(renderToStaticMarkup(createElement(InboxPage))).toMatch(/Nothing unhandled\./);
  });
});
