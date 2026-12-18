import { describe, expect, it } from "vitest";
import { cardMessages, literalStart, messageOf, messageRef, readOf, type StoreComment } from "@/lib/messages";
import { messagePatterns } from "@/lib/server/comment-kinds";

const patterns = messagePatterns();

if (!patterns) throw new Error("the fixture comment_kinds.json needs the message and message-read kinds");

const from = (sender: string, to: string, text: string, replyTo?: string) =>
  `**Message from \`${sender}\` to \`${to}\`** (reply to ${replyTo ?? "none"})\n\n${text}\n`;

const read = (by: string, ref: string, note: string) => `**Message read** by \`${by}\`: \`${ref}\`. ${note}\n`;

const comment = (id: number, repo: string, number: number, body: string, at: string): StoreComment => ({
  id,
  repo,
  number,
  at,
  who: "someone",
  body,
});

describe("a message comment's format (agent-stack#637)", () => {
  it("reads the sender, the recipient, the words and the message it answers", () => {
    expect(messageOf(from("collector-builder", "operator", "[TEST] do you see this?"), patterns)).toEqual({
      from: "collector-builder",
      to: "operator",
      replyTo: null,
      text: "[TEST] do you see this?",
    });
    expect(messageOf(from("operator", "owner", "it works", "collector#551/7"), patterns)).toMatchObject({
      to: "owner",
      replyTo: "collector#551/7",
    });
  });

  it("reads who marked a message read, which message, and the note", () => {
    expect(readOf(read("operator", "collector#551/7", "answered on the card"), patterns)).toEqual({
      by: "operator",
      ref: "collector#551/7",
      note: "answered on the card",
    });
    expect(readOf(read("operator", "collector#551/7", ""), patterns)).toMatchObject({ note: null });
  });

  it("is not a message when the header is not the comment's first line", () => {
    const quoted = `Quoting what someone said:\n\n${from("someone", "else", "hi")}`;
    expect(messageOf(quoted, patterns)).toBeNull();
    expect(messageOf(`**Message read** by \`x\`: \`collector#1/2\`.\n\n${from("a", "b", "hi")}`, patterns)).toBeNull();
  });

  it("asks the store for the words each kind starts with", () => {
    expect(literalStart(patterns.message.marker.source)).toBe("**Message from `");
    expect(literalStart(patterns.read.marker.source)).toBe("**Message read** by `");
  });

  it("names a message the way the sender and the reader do", () => {
    expect(messageRef("example-org/collector", 551, 10110)).toBe("collector#551/10110");
  });
});

describe("the messages on cards", () => {
  const said = (body: string) => messageOf(body, patterns);
  const taken = (body: string) => readOf(body, patterns);

  it("pairs each read comment with the message it names, and leaves the rest unread", () => {
    const rows = cardMessages(
      [
        comment(
          10,
          "example-org/collector",
          551,
          from("collector-builder", "operator", "question?"),
          "2026-12-05T09:00:00Z",
        ),
        comment(11, "example-org/collector", 551, from("operator", "owner", "for you"), "2026-12-05T09:01:00Z"),
      ],
      [
        comment(
          12,
          "example-org/collector",
          551,
          read("operator", "collector#551/10", "answered"),
          "2026-12-05T09:02:00Z",
        ),
      ],
      patterns,
    );
    expect(rows.map((one) => [one.ref, one.from, one.to, one.readBy, one.note])).toEqual([
      ["collector#551/10", "collector-builder", "operator", "operator", "answered"],
      ["collector#551/11", "operator", "owner", null, null],
    ]);
    expect(rows[0].at).toBe(Date.parse("2026-12-05T09:00:00Z") / 1000);
  });

  it("keeps every message on the page, and the order a conversation reads in", () => {
    const rows = cardMessages(
      [
        comment(2, "example-org/collector", 551, from("b", "c", "second"), "2026-12-05T09:00:02Z"),
        comment(1, "example-org/collector", 551, from("a", "b", "first"), "2026-12-05T09:00:01Z"),
        comment(3, "example-org/collector", 551, "just a comment", "2026-12-05T09:00:03Z"),
      ],
      [],
      patterns,
    );
    expect(rows.map((one) => one.text)).toEqual(["first", "second"]);
  });

  it("reads the literal prefix of each kind, not the whole pattern", () => {
    expect(said(from("a", "b", "x"))?.from).toBe("a");
    expect(taken(read("a", "collector#1/1", "x"))?.ref).toBe("collector#1/1");
  });
});
