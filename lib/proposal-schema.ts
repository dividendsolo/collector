import { z } from "zod";
import { webUrl } from "./links";
import { BUDGET_RANGES, DECIDERS, WORK_KINDS } from "./proposal-checks";
import { EMAIL_MAX, isEmail } from "./proposal-email";
import { LETTER_MAX } from "./proposal-letter";
import { PROPOSAL_STATUSES } from "./proposals";

export const NOTES_MAX = 20_000;

export const SOURCE_NAME = /^proposals\/[\w-]+\.md$/;

export const sourceNameFor = (id: string) => `proposals/${id}.md`;

const NO_MARKS = /[<>]/;
const NO_LINK = /https?:\/\/|www\./i;
const plain = (s: string) => !NO_MARKS.test(s) && !NO_LINK.test(s);

const realDay = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD")
  .refine(realDay, "a real day");

const label = (max: number) => z.string().trim().min(1).max(max).refine(plain, "no <, > or a link");

const savedSource = z
  .string()
  .trim()
  .max(200, "a saved email path")
  .refine((s) => SOURCE_NAME.test(s), "a saved email in proposals/");

const siteUrl = z
  .string()
  .trim()
  .max(500, "a site link of at most 500 characters")
  .refine((s) => webUrl(s) !== undefined && URL.canParse(s), "a site link that starts with https://");

const work = {
  repo: z
    .string()
    .trim()
    .max(200)
    .regex(/^[\w.-]+\/[\w.-]+$/, "a repo as owner/name")
    .nullable()
    .optional(),
  live_url: siteUrl.nullable().optional(),
  stage_url: siteUrl.nullable().optional(),
};

const unnamedAnswers = {
  what: z.enum(WORK_KINDS).nullable().optional(),
  budget: z.enum(BUDGET_RANGES).nullable().optional(),
  decides: z.enum(DECIDERS).nullable().optional(),
  live_by: day.nullable().optional(),
  letter: z.string().trim().max(LETTER_MAX).nullable().optional(),
  email: z
    .string()
    .trim()
    .max(EMAIL_MAX, `a client email of at most ${EMAIL_MAX} characters`)
    .refine(isEmail, "a client email address")
    .nullable()
    .optional(),
};

const fields = {
  client: label(100),
  title: label(100),
  amount: z.number().min(0).max(10_000_000),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, "a 3-letter currency code"),
  email: z
    .string()
    .trim()
    .max(EMAIL_MAX, `an email address of at most ${EMAIL_MAX} characters`)
    .refine(isEmail, "a client email address")
    .nullable()
    .default(null),
  status: z.enum(PROPOSAL_STATUSES),
  sent_at: day.nullable().default(null),
  decided_at: day.nullable().default(null),
  inquiry_at: day.nullable().default(null),
  notes: z
    .string()
    .trim()
    .max(NOTES_MAX, `notes are at most ${NOTES_MAX} characters`)
    .refine((s) => !NO_LINK.test(s), "no link")
    .default(""),
  letter: z.string().trim().max(LETTER_MAX, `the email is at most ${LETTER_MAX} characters`).nullable().default(null),
  source: savedSource.nullable().optional(),
  what: z.enum(WORK_KINDS).nullable().default(null),
  budget: z.enum(BUDGET_RANGES).nullable().default(null),
  decides: z.enum(DECIDERS).nullable().default(null),
  live_by: day.nullable().default(null),
  ...work,
};

export const proposalId = z.string().min(1).max(100);
export const leadId = z.string().trim().min(1).max(100);

export const addProposalSchema = z.object({
  ...fields,
  id: proposalId.optional(),
  created_at: z.number().int().min(0, "created_at is epoch ms").optional(),
  lead_id: leadId.nullable().default(null),
});
export const editProposalSchema = z.object({
  id: proposalId,
  ...fields,
  ...unnamedAnswers,
  lead_id: leadId.nullable().optional(),
});
export const proposalRecord = z.object({
  ...fields,
  source: savedSource.nullable().default(null),
  id: proposalId,
  lead_id: leadId.nullable().default(null),
  created_at: z.number(),
  updated_at: z.number(),
});

export type ProposalFields = z.infer<typeof addProposalSchema>;
export type ProposalEdit = Omit<z.infer<typeof editProposalSchema>, "id">;
