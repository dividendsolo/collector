import { rmSync } from "node:fs";
import { eq } from "drizzle-orm";
import { type Attachment, descriptionAttachmentsOf, type FileBytes, fileBytes, writeAttachments } from "./attachments";
import { type Card, cardJson, cardQuery, cardWith, type Refusal } from "./cards";
import { COMMENT_FIELD, commentsQuery } from "./comments";
import type { Store } from "./db";
import type { ImportCommentFields, ImportFields } from "./fields";
import { cards, events } from "./schema";

export const IMPORT_FIELD = "import";

const UPDATED_FIELD = "updated-at";

export type ImportInput = ImportFields;

export interface ImportResult {
  card: Card;
  changed: boolean;
}

type StoreWrite = Pick<Store, "select" | "insert" | "update">;

type CardRow = typeof cards.$inferSelect;

interface FieldChange {
  field: string;
  oldValue: string | null;
  newValue: string | null;
}

const REFRESHED_FIELDS = ["title", "body", "status", "priority", "type", "area"] as const;

const iso = (at: number) => new Date(at).toISOString();

const keyOf = (...parts: (string | number)[]) => parts.join("\u0000");

const commentFiles = (input: ImportInput): FileBytes[][] | Refusal => {
  const groups: FileBytes[][] = [];
  for (const comment of input.comments) {
    const files = fileBytes(comment.attachments);
    if ("error" in files) return files;
    groups.push(files);
  }
  return groups;
};

const writeComments = (
  tx: Pick<Store, "insert">,
  cardId: number,
  input: ImportInput,
  comments: { comment: ImportCommentFields; files: FileBytes[] }[],
  filesRoot: string,
  written: string[],
) => {
  for (const { comment, files } of comments) {
    const at = Date.parse(comment.at);
    const event = tx
      .insert(events)
      .values({
        cardId,
        at,
        who: comment.who,
        field: COMMENT_FIELD,
        oldValue: null,
        newValue: comment.body,
      })
      .returning()
      .get();
    writeAttachments(tx, {
      cardId,
      commentId: event.id,
      repo: input.repo,
      number: input.number,
      who: comment.who,
      at,
      files,
      filesRoot,
      written,
    });
  }
};

const createFromImport = (
  tx: StoreWrite,
  input: ImportInput,
  filesRoot: string,
  description: FileBytes[],
  comments: FileBytes[][],
  written: string[],
): Card => {
  const createdAt = Date.parse(input.createdAt);
  const row = tx
    .insert(cards)
    .values({
      repo: input.repo,
      number: input.number,
      title: input.title,
      body: input.body,
      status: input.status,
      priority: input.priority,
      type: input.type,
      area: input.area,
      createdAt,
      updatedAt: Date.parse(input.updatedAt),
    })
    .returning()
    .get();
  tx.insert(events)
    .values({
      cardId: row.id,
      at: createdAt,
      who: input.who,
      field: IMPORT_FIELD,
      oldValue: null,
      newValue: null,
    })
    .run();
  const attachments = writeAttachments(tx, {
    cardId: row.id,
    commentId: null,
    repo: input.repo,
    number: input.number,
    who: input.who,
    at: createdAt,
    files: description,
    filesRoot,
    written,
  });
  writeComments(
    tx,
    row.id,
    input,
    input.comments.map((comment, index) => ({ comment, files: comments[index] })),
    filesRoot,
    written,
  );
  return cardJson(row, Date.now(), { attachments });
};

const fieldChanges = (held: CardRow, input: ImportInput, updatedAt: number): FieldChange[] => {
  const changes: FieldChange[] = [];
  for (const field of REFRESHED_FIELDS) {
    if (held[field] === input[field]) continue;
    changes.push({ field, oldValue: held[field], newValue: input[field] });
  }
  if (held.updatedAt !== updatedAt) {
    changes.push({ field: UPDATED_FIELD, oldValue: iso(held.updatedAt), newValue: iso(updatedAt) });
  }
  return changes;
};

const missingComments = (tx: Pick<Store, "select">, cardId: number, input: ImportInput, files: FileBytes[][]) => {
  const held = new Set(
    commentsQuery(tx, cardId)
      .all()
      .map((comment) => keyOf(comment.who, comment.at)),
  );
  const missing: { comment: ImportCommentFields; files: FileBytes[] }[] = [];
  for (const [index, comment] of input.comments.entries()) {
    const key = keyOf(comment.who, Date.parse(comment.at));
    if (held.has(key)) continue;
    held.add(key);
    missing.push({ comment, files: files[index] });
  }
  return missing;
};

const missingDescriptionFiles = (tx: Pick<Store, "select">, cardId: number, description: FileBytes[]): FileBytes[] => {
  const held = new Set(
    (descriptionAttachmentsOf(tx, [cardId]).get(cardId) ?? []).map((file: Attachment) =>
      keyOf(file.name, file.type, file.size),
    ),
  );
  return description.filter(({ file, bytes }) => !held.has(keyOf(file.name, file.type, bytes.length)));
};

const refreshFromImport = (
  tx: StoreWrite,
  input: ImportInput,
  held: CardRow,
  filesRoot: string,
  description: FileBytes[],
  comments: FileBytes[][],
  written: string[],
): ImportResult => {
  const updatedAt = Date.parse(input.updatedAt);
  const changes = fieldChanges(held, input, updatedAt);
  const addedComments = missingComments(tx, held.id, input, comments);
  const addedFiles = missingDescriptionFiles(tx, held.id, description);
  let row = held;

  if (changes.length) {
    const values: Record<string, string | number | null> = { updatedAt };
    for (const change of changes) {
      if (change.field !== UPDATED_FIELD) values[change.field] = change.newValue;
      tx.insert(events)
        .values({
          cardId: held.id,
          at: updatedAt,
          who: input.who,
          field: change.field,
          oldValue: change.oldValue,
          newValue: change.newValue,
        })
        .run();
    }
    const updated = tx
      .update(cards)
      .set(values as Partial<typeof cards.$inferInsert>)
      .where(eq(cards.id, held.id))
      .returning()
      .get();
    if (updated) row = updated;
  }

  if (addedFiles.length)
    writeAttachments(tx, {
      cardId: held.id,
      commentId: null,
      repo: input.repo,
      number: input.number,
      who: input.who,
      at: updatedAt,
      files: addedFiles,
      filesRoot,
      written,
    });

  writeComments(tx, held.id, input, addedComments, filesRoot, written);

  const wrote = changes.length > 0 || addedComments.length > 0 || addedFiles.length > 0;
  return { card: cardWith(tx, row), changed: wrote };
};

export const importCard = (db: Store, input: ImportInput, filesRoot: string): ImportResult | Refusal => {
  const createdAt = Date.parse(input.createdAt);

  const descriptionFiles = fileBytes(input.attachments);
  if ("error" in descriptionFiles) return descriptionFiles;
  const filesOfComments = commentFiles(input);
  if ("error" in filesOfComments) return filesOfComments;

  const written: string[] = [];
  try {
    return db.transaction((tx) => {
      const held = cardQuery(tx, input.repo, input.number).get();
      if (!held)
        return {
          card: createFromImport(tx, input, filesRoot, descriptionFiles, filesOfComments, written),
          changed: true,
        };
      if (!input.refresh)
        return { error: `${input.repo}#${input.number} is already in the store`, code: 409 } satisfies Refusal;
      if (held.createdAt !== createdAt)
        return {
          error: `a refresh keeps ${input.repo}#${input.number}'s createdAt ${iso(held.createdAt)}, not ${iso(createdAt)}`,
          code: 400,
        } satisfies Refusal;
      return refreshFromImport(tx, input, held, filesRoot, descriptionFiles, filesOfComments, written);
    });
  } catch (error) {
    for (const path of written) rmSync(path, { force: true });
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("UNIQUE constraint failed"))
      return { error: `${input.repo}#${input.number} is already in the store`, code: 409 };
    throw error;
  }
};
