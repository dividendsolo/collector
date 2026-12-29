import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;

const narrowBlocks = () =>
  [...css.matchAll(/@media \(max-width: (\d+)px\) \{([\s\S]*?)\n {2}\}/g)]
    .filter((m) => Number(m[1]) >= 425)
    .map((m) => m[2]);

describe("the Inbox at tablet width (collector#89)", () => {
  it("stacks until the four fixed columns leave room for the message", () => {
    expect(css).toMatch(/@media \(max-width: 900px\) \{[^@]*table\.inbox/);
  });
});

describe("the Inbox on a phone (425 wide)", () => {
  const block = narrowBlocks().find((b) => b.includes("table.inbox")) ?? "";

  it("stacks each row instead of a table wider than the screen", () => {
    expect(block).toMatch(/table\.inbox thead \{\s*display: none;/);
    expect(block).toMatch(/table\.inbox tr \{[^}]*display: grid;/);
  });

  it("puts the time and the Handled button on one line under the message", () => {
    expect(block).toMatch(/table\.inbox td\.inbox-wide \{[^}]*min-width: 0;/);
    expect(block).toMatch(/table\.inbox tr\.row td\.inbox-mono \{[^}]*grid-column: 1;/);
    expect(block).toMatch(/table\.inbox tr\.row td\.inbox-actions \{[^}]*grid-column: 2;/);
  });

  it("keeps the agent line under the message, at the panel's own size", () => {
    expect(css).toMatch(/table\.inbox tr\.row td\.wide \.inbox-sub \{\s*display: block;/);
    expect(css).toMatch(/^ {2}\.inbox-panel \.inbox-sub,/m);
    expect(block).not.toMatch(/td\.wide \{[^}]*display: none/);
  });

  it("keeps the sender and the recipient on one line of their own", () => {
    expect(block).toMatch(/table\.inbox td\.from \{\s*[^}]*grid-column: 1;/);
    expect(block).toMatch(/table\.inbox td\.to \{[^}]*grid-column: 2;/);
  });

  it("gives a long recipient no more than half the line, so the sender stays readable", () => {
    expect(block).toMatch(/table\.inbox td\.to \{[^}]*max-width: 50vw;/);
  });
});
