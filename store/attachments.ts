import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { asc, inArray } from "drizzle-orm";
import type { Store } from "./db";
import { ATTACHMENT_EXTENSIONS, ATTACHMENT_MAX_BYTES, type AttachmentInput } from "./fields";
import { attachments } from "./schema";

export interface Attachment {
  id: number;
  name: string;
  type: string;
  size: number;
}

export interface AttachmentRow extends Attachment {
  cardId: number;
  commentId: number | null;
}

export interface AttachmentRefusal {
  error: string;
  code: 400;
}

export interface FileBytes {
  file: AttachmentInput;
  bytes: Buffer;
}

const maxMegabytes = ATTACHMENT_MAX_BYTES / (1024 * 1024);

export const fileBytes = (files: AttachmentInput[]): FileBytes[] | AttachmentRefusal => {
  const read = files.map((file) => ({ file, bytes: Buffer.from(file.data, "base64") }));
  const tooBig = read.find(({ bytes }) => bytes.length > ATTACHMENT_MAX_BYTES);
  if (tooBig) return { error: `${tooBig.file.name} is larger than ${maxMegabytes} MB`, code: 400 };
  const empty = read.find(({ bytes }) => bytes.length === 0);
  if (empty) return { error: `${empty.file.name} is empty`, code: 400 };
  return read;
};

export const attachmentPath = (root: string, repo: string, number: number, id: number, type: string) => {
  const path = resolve(root, repo, String(number), `${id}.${ATTACHMENT_EXTENSIONS[type] ?? "bin"}`);
  const inside = resolve(root);
  if (path !== inside && !path.startsWith(`${inside}${sep}`)) throw new Error(`${path} is outside ${inside}`);
  return path;
};

export interface AttachmentWrite {
  cardId: number;
  commentId: number | null;
  repo: string;
  number: number;
  who: string;
  at: number;
  files: FileBytes[];
  filesRoot: string;
  written: string[];
}

export const writeAttachments = (tx: Pick<Store, "insert">, write: AttachmentWrite): Attachment[] => {
  const saved: Attachment[] = [];
  for (const { file, bytes } of write.files) {
    const row = tx
      .insert(attachments)
      .values({
        cardId: write.cardId,
        commentId: write.commentId,
        name: file.name,
        type: file.type,
        size: bytes.length,
        who: write.who,
        at: write.at,
      })
      .returning()
      .get();
    const path = attachmentPath(write.filesRoot, write.repo, write.number, row.id, file.type);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
    write.written.push(path);
    saved.push({ id: row.id, name: row.name, type: row.type, size: row.size });
  }
  return saved;
};

export const attachmentsForCards = (db: Pick<Store, "select">, ids: number[]) =>
  db
    .select({
      id: attachments.id,
      cardId: attachments.cardId,
      commentId: attachments.commentId,
      name: attachments.name,
      type: attachments.type,
      size: attachments.size,
    })
    .from(attachments)
    .where(inArray(attachments.cardId, ids))
    .orderBy(asc(attachments.id));

const grouped = (rows: AttachmentRow[], key: "cardId" | "commentId"): Map<number, Attachment[]> => {
  const by = new Map<number, Attachment[]>();
  for (const row of rows) {
    const owner = row[key];
    if (owner === null) continue;
    const held = by.get(owner) ?? [];
    held.push({ id: row.id, name: row.name, type: row.type, size: row.size });
    by.set(owner, held);
  }
  return by;
};

export const descriptionAttachmentsOf = (db: Pick<Store, "select">, ids: number[]): Map<number, Attachment[]> => {
  if (!ids.length) return new Map();
  const files = attachmentsForCards(db, ids)
    .all()
    .filter((row) => row.commentId === null);
  return grouped(files, "cardId");
};

export const commentAttachmentsOf = (db: Pick<Store, "select">, cardId: number): Map<number, Attachment[]> => {
  const files = attachmentsForCards(db, [cardId])
    .all()
    .filter((row) => row.commentId !== null);
  return grouped(files, "commentId");
};
