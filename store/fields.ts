import { z } from "zod";
import { AREA, CARD_FIELDS, PRIORITY, STATUS, TYPE, WORKING_STATUS } from "../lib/card-store";

export { AREA, PRIORITY, STATUS, TYPE };

const tuple = (values: string[]) => values as [string, ...string[]];

export const statusSchema = z.enum(tuple(STATUS));
export const prioritySchema = z.enum(tuple(PRIORITY));
export const typeSchema = z.enum(tuple(TYPE));
export const areaSchema = z.enum(tuple(AREA));

const REPO_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

const REPO_SEGMENT = /^(?!\.{1,2}$)[A-Za-z0-9._-]+$/;

export const safeRepo = (repo: string) =>
  REPO_PATTERN.test(repo) && repo.split("/").every((segment) => REPO_SEGMENT.test(segment));

export const repoSchema = z.string().refine(safeRepo, "repo must be owner/name");

export const BLOCKER_PATTERN = /^[^/\s#]+\/[^/\s#]+#\d+$/;

export const blockerSchema = z.string().regex(BLOCKER_PATTERN, "a blocker is owner/name#n");

export const cardRefSchema = z.string().regex(BLOCKER_PATTERN, "a card is owner/name#n");

const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;

export const isNotBeforeDate = (value: string): boolean => {
  const parts = DATE.exec(value);
  if (!parts) return false;
  const [, y, mo, d, h, mi] = parts;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const date = new Date(Date.UTC(year, month - 1, day));
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  if (!real) return false;
  return h === undefined || (Number(h) < 24 && Number(mi) < 60);
};

export const notBeforeSchema = z.strictObject({
  at: z.string().refine(isNotBeforeDate, "not-before is a date as YYYY-MM-DD, with an optional THH:MM time"),
  status: statusSchema,
  reason: z.string().trim().min(1, "a schedule names its reason").max(500),
});

export type NotBeforeFields = z.infer<typeof notBeforeSchema>;

export const cardSchema = z.object({
  repo: repoSchema,
  number: z.number().int().positive(),
  title: z.string().min(1),
  body: z.string(),
  status: statusSchema,
  priority: prioritySchema,
  type: typeSchema,
  area: areaSchema,
});

export type CardFields = z.infer<typeof cardSchema>;

export const CARD_CHANGES = [...CARD_FIELDS, "blockedBy", "notBefore", "labels"] as const;

export const labelSchema = z
  .string()
  .trim()
  .min(1, "a label names something")
  .max(50, "a label is at most 50 characters");

export const updateSchema = z
  .strictObject({
    who: z.string().min(1, "who names who made the change"),
    status: statusSchema.optional(),
    priority: prioritySchema.optional(),
    type: typeSchema.optional(),
    area: areaSchema.optional(),
    blockedBy: z.array(blockerSchema).max(50).optional(),
    notBefore: notBeforeSchema.nullable().optional(),
    labels: z.array(labelSchema).optional(),
  })
  .refine(
    (given) => CARD_CHANGES.some((field) => given[field] !== undefined),
    `name at least one of ${CARD_CHANGES.join(", ")}`,
  );

export const whoSchema = z.string().trim().min(1).max(120);

export const parentBody = z.strictObject({
  who: whoSchema,
  parent: cardRefSchema.nullable(),
});

export const createSchema = z.strictObject({
  repo: repoSchema,
  title: z.string().trim().min(1, "a card needs a title"),
  body: z.string().default(""),
  status: statusSchema,
  priority: prioritySchema,
  type: typeSchema,
  area: areaSchema,
  who: whoSchema,
});

export const claimBody = z.strictObject({
  from: statusSchema,
  to: statusSchema.default(WORKING_STATUS),
  who: whoSchema,
});

export const renewBody = z.strictObject({ who: whoSchema });

export const floorBody = z.strictObject({
  floor: z.number().int().min(1, "a floor is a whole number of one or more"),
});

export const releaseBody = z.strictObject({ who: whoSchema });

export const issuesOf = (error: z.ZodError) =>
  error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ");

export const ATTACHMENT_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

export const ATTACHMENTS_MAX = 5;

export const IMPORT_ATTACHMENTS_MAX = 20;

export const COMMENT_ATTACHMENTS_MAX = 50;

export const ATTACHMENT_MAX_BYTES = 8 * 1024 * 1024;

export const IMPORT_BODY_MAX_BYTES = 256 * 1024 * 1024;

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const BASE64_MAX = Math.ceil((ATTACHMENT_MAX_BYTES * 4) / 3) + 4;

export const attachmentSchema = z.strictObject({
  name: z.string().trim().min(1, "an attachment names its file").max(200),
  type: z.enum(Object.keys(ATTACHMENT_EXTENSIONS) as [string, ...string[]]),
  data: z
    .string()
    .max(BASE64_MAX, `an attachment is at most ${ATTACHMENT_MAX_BYTES / (1024 * 1024)} MB`)
    .regex(BASE64, "data is base64"),
});

export type AttachmentInput = z.infer<typeof attachmentSchema>;

export const attachmentsSchema = z.strictObject({
  attachments: z
    .array(attachmentSchema)
    .min(1, "attach at least one file")
    .max(IMPORT_ATTACHMENTS_MAX, `at most ${IMPORT_ATTACHMENTS_MAX} files at once`),
});

export const commentSchema = z
  .strictObject({
    who: whoSchema,
    body: z.string().max(200_000).default(""),
    attachments: z.array(attachmentSchema).max(ATTACHMENTS_MAX).default([]),
  })
  .refine((given) => given.body.trim().length > 0 || given.attachments.length > 0, "a comment is words or a file");

const ISO_TIME = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export const isIsoTime = (value: string): boolean => {
  const parts = ISO_TIME.exec(value);
  if (!parts) return false;
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real && Number.isFinite(Date.parse(value));
};

export const isoTimeSchema = z.string().refine(isIsoTime, "a time is an ISO 8601 timestamp, like 2026-12-01T12:34:56Z");

export const importCommentSchema = z.strictObject({
  who: whoSchema,
  at: isoTimeSchema,
  body: z.string().max(200_000),
  attachments: z.array(attachmentSchema).max(IMPORT_ATTACHMENTS_MAX).default([]),
});

export type ImportCommentFields = z.infer<typeof importCommentSchema>;

export const importSchema = z
  .strictObject({
    repo: repoSchema,
    number: z.number().int().positive(),
    title: z.string().trim().min(1, "a card needs a title"),
    body: z.string().default(""),
    status: statusSchema,
    priority: prioritySchema,
    type: typeSchema,
    area: areaSchema,
    createdAt: isoTimeSchema,
    updatedAt: isoTimeSchema,
    who: whoSchema,
    refresh: z.boolean().default(false),
    attachments: z.array(attachmentSchema).max(IMPORT_ATTACHMENTS_MAX).default([]),
    comments: z.array(importCommentSchema).default([]),
  })
  .refine((given) => Date.parse(given.updatedAt) >= Date.parse(given.createdAt), "updatedAt is before createdAt")
  .refine(
    (given) => given.comments.every((comment) => Date.parse(comment.at) >= Date.parse(given.createdAt)),
    "a comment is dated before the card's createdAt",
  );

export type ImportFields = z.infer<typeof importSchema>;
