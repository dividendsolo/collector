import { rmSync } from "node:fs";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { type Attachment, attachmentPath, commentAttachmentsOf, fileBytes, writeAttachments } from "./attachments";
import { cardQuery } from "./cards";
import type { Store } from "./db";
import { type AttachmentInput, COMMENT_ATTACHMENTS_MAX } from "./fields";
import { attachments, cards, events } from "./schema";

export const COMMENT_FIELD = "comment";

export interface Comment {
  id: number;
  at: string;
  who: string;
  body: string;
  attachments: Attachment[];
}

export interface CommentRefusal {
  error: string;
  code: 400 | 404;
}

export interface CommentInput {
  who: string;
  body: string;
  attachments: AttachmentInput[];
}

export interface StoredAttachment extends Attachment {
  path: string;
}

export interface ScanComment {
  id: number;
  repo: string;
  number: number;
  at: string;
  who: string;
  body: string;
}

const iso = (at: number) => new Date(at).toISOString();

export const feedQuery = (db: Pick<Store, "select">, first: string | null, limit: number) =>
  db
    .select({
      id: events.id,
      at: events.at,
      who: events.who,
      body: events.newValue,
      repo: cards.repo,
      number: cards.number,
    })
    .from(events)
    .innerJoin(cards, eq(events.cardId, cards.id))
    .where(
      and(
        eq(events.field, COMMENT_FIELD),
        first ? sql`substr(${events.newValue}, 1, ${first.length}) = ${first}` : undefined,
      ),
    )
    .orderBy(desc(events.at), desc(events.id))
    .limit(limit);

export const commentsFeed = (db: Store, first: string | null, limit: number): ScanComment[] =>
  feedQuery(db, first, limit)
    .all()
    .map((row) => ({
      id: row.id,
      repo: row.repo,
      number: row.number,
      at: iso(row.at),
      who: row.who,
      body: row.body ?? "",
    }));

export const commentsQuery = (db: Pick<Store, "select">, cardId: number) =>
  db
    .select({ id: events.id, at: events.at, who: events.who, body: events.newValue })
    .from(events)
    .where(and(eq(events.cardId, cardId), eq(events.field, COMMENT_FIELD)))
    .orderBy(asc(events.at), asc(events.id));

export const commentsOf = (db: Store, repo: string, number: number): Comment[] | null => {
  const card = cardQuery(db, repo, number).get();
  if (!card) return null;
  const files = commentAttachmentsOf(db, card.id);
  return commentsQuery(db, card.id)
    .all()
    .map((row) => ({
      id: row.id,
      at: iso(row.at),
      who: row.who,
      body: row.body ?? "",
      attachments: files.get(row.id) ?? [],
    }));
};

export const insertComment = (
  db: Store,
  repo: string,
  number: number,
  input: CommentInput,
  filesRoot: string,
  now = Date.now(),
): Comment | CommentRefusal => {
  const card = cardQuery(db, repo, number).get();
  if (!card) return { error: `no card ${repo}#${number}`, code: 404 };

  const files = fileBytes(input.attachments);
  if ("error" in files) return files;

  const written: string[] = [];
  try {
    return db.transaction((tx) => {
      const comment = tx
        .insert(events)
        .values({
          cardId: card.id,
          at: now,
          who: input.who,
          field: COMMENT_FIELD,
          oldValue: null,
          newValue: input.body.trim() ? input.body : "",
        })
        .returning()
        .get();
      const saved = writeAttachments(tx, {
        cardId: card.id,
        commentId: comment.id,
        repo,
        number,
        who: input.who,
        at: now,
        files,
        filesRoot,
        written,
      });
      tx.update(cards).set({ updatedAt: now }).where(eq(cards.id, card.id)).run();
      return {
        id: comment.id,
        at: new Date(now).toISOString(),
        who: input.who,
        body: comment.newValue ?? "",
        attachments: saved,
      };
    });
  } catch (error) {
    for (const path of written) rmSync(path, { force: true });
    throw error;
  }
};

export const attachToComment = (
  db: Store,
  repo: string,
  number: number,
  commentId: number,
  files: AttachmentInput[],
  filesRoot: string,
  now = Date.now(),
): Comment | CommentRefusal => {
  const card = cardQuery(db, repo, number).get();
  if (!card) return { error: `no card ${repo}#${number}`, code: 404 };

  const comment = commentsQuery(db, card.id)
    .all()
    .find((one) => one.id === commentId);
  if (!comment) return { error: `no comment ${commentId} on ${repo}#${number}`, code: 404 };

  const held = commentAttachmentsOf(db, card.id).get(commentId) ?? [];
  if (held.length + files.length > COMMENT_ATTACHMENTS_MAX)
    return { error: `comment ${commentId} holds ${held.length} of ${COMMENT_ATTACHMENTS_MAX} files`, code: 400 };

  const read = fileBytes(files);
  if ("error" in read) return read;

  const written: string[] = [];
  let saved: Attachment[];
  try {
    saved = db.transaction((tx) =>
      writeAttachments(tx, {
        cardId: card.id,
        commentId,
        repo,
        number,
        who: comment.who,
        at: now,
        files: read,
        filesRoot,
        written,
      }),
    );
  } catch (error) {
    for (const path of written) rmSync(path, { force: true });
    throw error;
  }

  return {
    id: comment.id,
    at: iso(comment.at),
    who: comment.who,
    body: comment.body ?? "",
    attachments: [...held, ...saved],
  };
};

export const attachmentOf = (
  db: Store,
  repo: string,
  number: number,
  id: number,
  filesRoot: string,
): StoredAttachment | null => {
  const row = db
    .select({
      id: attachments.id,
      name: attachments.name,
      type: attachments.type,
      size: attachments.size,
    })
    .from(attachments)
    .innerJoin(cards, eq(attachments.cardId, cards.id))
    .where(and(eq(attachments.id, id), eq(cards.repo, repo), eq(cards.number, number)))
    .limit(1)
    .get();
  if (!row) return null;
  return { ...row, path: attachmentPath(filesRoot, repo, number, row.id, row.type) };
};
