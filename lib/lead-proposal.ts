import { deciderOf, rangeOf, workKindOf } from "./proposal-checks";
import { isEmail } from "./proposal-email";
import type { ProposalFields } from "./proposal-schema";

export const CONTACT_TITLE = "Contact form";

export type TierPrices = Record<string, number>;

export interface Lead {
  id: string;
  name: string;
  email: string;
  message: string;
  at: string;
  project: string | null;
  budget: string | null;
  decider: string | null;
  deadline: string | null;
}

const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi;
const MARKS = /[<>]/g;
const META = /^(?:Tier|Code):[^\n]*\n?/;
const PRICED = /^(.*?)\s*\(\$([\d,]+)\)$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const domainOf = (match: string): string => {
  const bare = match.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
  return bare.split(/[/?#]/)[0] || bare;
};

export const withoutLinks = (text: string): string =>
  text
    .replace(LINK, domainOf)
    .replace(/https?:\/\//gi, "")
    .replace(/www\./gi, "");

const clean = (value: unknown, max: number): string =>
  typeof value === "string" ? withoutLinks(value).replace(MARKS, "").trim().replace(/\s+/g, " ").slice(0, max) : "";

const pad = (n: number) => String(n).padStart(2, "0");

const localDay = (at: Date): string => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;

const dayOf = (stamp: string | null): string | null => {
  const text = typeof stamp === "string" ? stamp.trim() : "";
  if (!text) return null;
  if (DAY.test(text)) return text;
  const at = new Date(text);
  return Number.isNaN(at.getTime()) ? null : localDay(at);
};

const tierLine = (message: string): string => {
  const line = /^Tier:[ \t]*(.+)$/m.exec(message);
  return line ? line[1].trim() : "";
};

export function leadTier(message: string, prices: TierPrices | undefined): { title: string; amount: number } {
  const line = tierLine(message);
  if (!line) return { title: CONTACT_TITLE, amount: 0 };
  const priced = PRICED.exec(line);
  const name = priced ? priced[1] : line;
  const title = clean(name, 100);
  if (!title) return { title: CONTACT_TITLE, amount: 0 };
  const amount = priced ? Number(priced[2].replace(/,/g, "")) : prices?.[name];
  return { title, amount: typeof amount === "number" && Number.isFinite(amount) ? amount : 0 };
}

export function leadMessage(message: string): string {
  let body = message;
  for (let i = 0; i < 2; i += 1) {
    const meta = META.exec(body);
    if (meta?.index !== 0) break;
    body = body.slice(meta[0].length);
  }
  return body.trim() || message.trim();
}

export function leadProposal(lead: Lead, prices: TierPrices | undefined): ProposalFields {
  const { title, amount } = leadTier(lead.message, prices);
  const notes = `${withoutLinks(leadMessage(lead.message))}\n\n${lead.email}`.trim();
  return {
    client: clean(lead.name, 100) || clean(lead.email, 100) || CONTACT_TITLE,
    title,
    amount,
    currency: "USD",
    email: isEmail(lead.email) ? lead.email.trim() : null,
    status: "draft",
    sent_at: dayOf(lead.at),
    decided_at: null,
    inquiry_at: dayOf(lead.at),
    notes: notes.slice(0, 20_000),
    letter: null,
    what: workKindOf(clean(lead.project, 100)) ?? null,
    budget: rangeOf(clean(lead.budget, 100)) ?? null,
    decides: deciderOf(clean(lead.decider, 100)) ?? null,
    live_by: dayOf(lead.deadline),
    lead_id: lead.id,
  };
}
