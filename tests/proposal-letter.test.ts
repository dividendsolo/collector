import { describe, expect, it } from "vitest";
import { BUDGET_RANGES, DECIDERS, WORK_KINDS } from "@/lib/proposal-checks";
import { type LetterFields, letterFor, letterOf, senderName } from "@/lib/proposal-letter";

const SIGNER = "Ada";

const at = (over: Partial<LetterFields> = {}): LetterFields => ({
  client: "Acme Corp",
  title: "Website rebuild",
  amount: 5000,
  currency: "USD",
  what: "website",
  notes: "We need a site that we can update without a developer.",
  budget: "5k-15k",
  decides: "my-company",
  live_by: "2027-02-01",
  ...over,
});

const tbdLine = (text: string) => text.split("\n").find((line) => line.startsWith("TBD:")) ?? "";

const signing = (text: string) => text.split("\n").at(-1);

const section = (text: string, head: string) => text.split(`${head}\n`)[1]?.split("\n\n")[0] ?? "";

describe("the email Draft proposal writes from the fields (collector#633)", () => {
  it("names every empty field in the TBD line at the top", () => {
    const line = tbdLine(letterOf(at({ what: null, live_by: null }), SIGNER));
    expect(line).toBe("TBD: the scope and the deadline.");
  });

  it("keeps the email already written, and drafts one for a row that has none", () => {
    const written = "Subject: Proposal for Acme Corp: Website rebuild\n\nHi Acme Corp,\n\nA line Ada wrote.";
    expect(letterFor({ ...at(), letter: written }, SIGNER)).toBe(written);
    expect(letterFor({ ...at(), letter: "" }, SIGNER)).toBe(letterOf(at(), SIGNER));
    expect(letterFor({ ...at(), letter: null }, SIGNER)).toBe(letterOf(at(), SIGNER));
  });

  it("writes no TBD line when every field is set", () => {
    const text = letterOf(at(), SIGNER);
    expect(text).not.toContain("TBD");
  });

  it("says TBD in the section of a field that is empty", () => {
    const text = letterOf(at({ what: null, notes: "" }), SIGNER);
    expect(section(text, "What will be built")).toBe("TBD.");
    expect(section(text, "What you asked for")).toBe("TBD.");
  });

  it("writes every part of the proposal the client reads, and signs it with the configured name", () => {
    const text = letterOf(at(), SIGNER);
    expect(text.startsWith("Subject: Proposal for Acme Corp: Website rebuild")).toBe(true);
    expect(text).toContain("Hi Acme Corp,");
    expect(section(text, "What will be built")).toBe("A website.");
    expect(text).toContain("We need a site that we can update without a developer.");
    expect(text).toContain("Live by February 1, 2027.");
    expect(text).toContain("$5,000");
    for (const head of [
      "What will be built",
      "What you asked for",
      "What is not included",
      "Who does what",
      "Timeline",
      "Review rounds",
      "To start",
    ])
      expect(text, head).toContain(head);
    expect(signing(text)).toBe(SIGNER);
    expect(text.trimEnd()).toBe(text);
  });

  it("names the missing sender in the TBD line and closes with TBD, so no person is written in the source", () => {
    const text = letterOf(at(), "");
    expect(tbdLine(text)).toBe("TBD: your name.");
    expect(signing(text)).toBe("TBD.");
  });

  it("signs with the configured owner name, and asks for the name when the page has none", () => {
    process.env.NEXT_PUBLIC_COLLECTOR_OWNER = "ada";
    expect(senderName()).toBe("Ada");
    delete process.env.NEXT_PUBLIC_COLLECTOR_OWNER;
    expect(senderName()).toBe("");
    expect(signing(letterOf(at(), senderName()))).toBe("TBD.");
  });

  it("writes the client's budget beside the price, and nothing about a budget the row does not hold", () => {
    const text = letterOf(at(), SIGNER);
    expect(section(text, "To start")).toContain("You named a budget of $5,000 to $15,000.");
    expect(section(text, "To start")).toContain("The price for the scope above is $5,000.");
    expect(letterOf(at({ budget: null }), SIGNER)).not.toContain("You named a budget");
  });

  it("is plain paragraphs: no Markdown from the notes, no setext rule, no list marks", () => {
    const text = letterOf(
      at({ notes: "> A quoted line\n\n* **Diagram:** Lead → Close\n### Heading\n- one item" }),
      SIGNER,
    );
    expect(text).toContain("A quoted line");
    expect(text).toContain("Diagram: Lead → Close");
    expect(text).toContain("Heading");
    expect(text).not.toMatch(/^\s{0,3}#{1,6}\s/m);
    expect(text).not.toMatch(/^\s*[-*>]\s/m);
    expect(text).not.toContain("**");
    expect(text).not.toContain("](");
    expect(text).not.toContain("`");
  });

  const WHAT: Record<(typeof WORK_KINDS)[number], string> = {
    website: "A website.",
    "web-app": "A web app.",
    "agent-crew": "An agent crew.",
    other: "Something else: the work you describe below.",
  };

  it.each(WORK_KINDS)("writes what will be built in words for %s", (what) => {
    expect(section(letterOf(at({ what }), SIGNER), "What will be built")).toBe(WHAT[what]);
  });

  const BUDGET: Record<(typeof BUDGET_RANGES)[number], string> = {
    "under-1k": "You named a budget of under $1,000.",
    "1k-5k": "You named a budget of $1,000 to $5,000.",
    "5k-15k": "You named a budget of $5,000 to $15,000.",
    "15k-plus": "You named a budget of $15,000 or more.",
    "not-sure": "You are not sure of the budget yet, so the price below is the number to weigh.",
  };

  it.each(BUDGET_RANGES)("writes the budget in words for %s", (budget) => {
    const start = section(letterOf(at({ budget }), SIGNER), "To start");
    expect(start.startsWith(BUDGET[budget])).toBe(true);
    expect(start).not.toContain(budget);
  });

  const DECIDES: Record<(typeof DECIDERS)[number], string> = {
    me: "You decide and pay.",
    "my-company": "Your company decides and pays.",
    "someone-else": "Someone else decides and pays: tell me who signs, and I send this to them too.",
  };

  it.each(DECIDERS)("writes who decides in a sentence that reads right for %s", (decides) => {
    expect(
      section(letterOf(at({ decides }), SIGNER), "Who does what").startsWith(`${DECIDES[decides]} I build it`),
    ).toBe(true);
  });
});
