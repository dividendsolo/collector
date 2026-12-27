import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProposalForm } from "@/components/proposal-form";

const draft = {
  client: "",
  email: "",
  title: "",
  amount: "",
  currency: "USD",
  status: "draft",
  sent_at: "",
  decided_at: "",
  inquiry_at: "",
  notes: "",
  what: "",
  budget: "",
  decides: "",
  live_by: "",
  letter: "",
  repo: "",
  live_url: "",
  stage_url: "",
} as const;

const currencyInput = () => {
  const html = renderToStaticMarkup(
    createElement(ProposalForm, { draft: { ...draft }, onSaved: () => {}, onCancel: () => {} }),
  );
  const tag = html.match(/Currency<input[^>]*>/)?.[0];
  expect(tag).toBeDefined();
  return tag as string;
};

describe("the proposal form's Currency field (collector#285, collector#339)", () => {
  it("turns autocorrect and spell check off, so a phone keeps the code as typed", () => {
    const tag = currencyInput();
    expect(tag).toContain('autoCorrect="off"');
    expect(tag).toContain('spellCheck="false"');
  });

  it("leaves the code's case alone, and the server capitalises it on save", () => {
    expect(currencyInput()).toContain('autoCapitalize="none"');
  });
});
