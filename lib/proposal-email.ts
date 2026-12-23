import { localDay } from "./proposal-checks";
import type { ProposalEdit } from "./proposal-schema";
import type { Proposal } from "./proposals";

export const EMAIL_MAX = 200;

const ADDRESS = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export const isEmail = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length <= EMAIL_MAX && ADDRESS.test(value.trim());

export interface MailText {
  subject: string;
  text: string;
}

const SUBJECT = /^subject:\s*(.+)$/i;

export const mailOf = (p: Pick<Proposal, "client" | "title" | "letter">): MailText => {
  const lines = (p.letter || "").trim().split("\n");
  const named = SUBJECT.exec((lines[0] || "").trim());
  return {
    subject: named ? named[1].trim() : `Proposal for ${p.client}: ${p.title}`,
    text: (named ? lines.slice(1) : lines).join("\n").trim(),
  };
};

export const mailtoHref = (email: string, mail: MailText): string =>
  `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.text)}`;

export const sentEdit = (p: Proposal, at: Date = new Date()): ProposalEdit => ({
  client: p.client,
  title: p.title,
  amount: p.amount,
  currency: p.currency,
  email: p.email,
  status: "pending",
  sent_at: localDay(at),
  decided_at: p.decided_at,
  inquiry_at: p.inquiry_at,
  notes: p.notes,
  what: p.what,
  budget: p.budget,
  decides: p.decides,
  live_by: p.live_by,
  lead_id: p.lead_id,
});
