import { ownerKey } from "./owner";

export interface MessagePatterns {
  message: { marker: RegExp; from: RegExp; to: RegExp; replyTo: RegExp };
  read: { marker: RegExp; by: RegExp; ref: RegExp };
}

export interface StoreComment {
  id: number;
  repo: string;
  number: number;
  at: string;
  who: string;
  body: string;
}

export interface CardMessage {
  repo: string;
  number: number;
  id: number;
  ref: string;
  from: string;
  to: string;
  replyTo: string | null;
  text: string;
  at: number | null;
  readBy: string | null;
  note: string | null;
}

export const OWNER = ownerKey(process.env.NEXT_PUBLIC_COLLECTOR_OWNER);

const firstLine = (body: string) => body.split("\n", 1)[0] ?? "";

export const messageRef = (repo: string, number: number, id: number) => `${repo.split("/").pop()}#${number}/${id}`;

export function messageOf(
  body: string,
  patterns: MessagePatterns,
): { from: string; to: string; replyTo: string | null; text: string } | null {
  const line = firstLine(body);
  if (!patterns.message.marker.test(line)) return null;
  const from = line.match(patterns.message.from)?.[1];
  const to = line.match(patterns.message.to)?.[1];
  const reply = line.match(patterns.message.replyTo)?.[1];
  if (!from || !to || reply === undefined) return null;
  return {
    from,
    to,
    replyTo: reply === "none" ? null : reply,
    text: body.split("\n").slice(1).join("\n").trim(),
  };
}

export function readOf(
  body: string,
  patterns: MessagePatterns,
): { by: string; ref: string; note: string | null } | null {
  const line = firstLine(body);
  if (!patterns.read.marker.test(line)) return null;
  const by = line.match(patterns.read.by)?.[1];
  const ref = line.match(patterns.read.ref)?.[1];
  if (!by || !ref) return null;
  const rest = line
    .slice(line.indexOf(ref) + ref.length)
    .replace(/^`?[.:]?\s*/, "")
    .trim();
  return { by, ref, note: rest || null };
}

export function cardMessages(feed: StoreComment[], readFeed: StoreComment[], patterns: MessagePatterns): CardMessage[] {
  const read = new Map<string, { by: string; note: string | null }>();
  for (const one of readFeed) {
    const readOne = readOf(one.body, patterns);
    if (readOne) read.set(readOne.ref, { by: readOne.by, note: readOne.note });
  }
  const messages: CardMessage[] = [];
  for (const one of feed) {
    const said = messageOf(one.body, patterns);
    if (!said) continue;
    const ref = messageRef(one.repo, one.number, one.id);
    const readBy = read.get(ref);
    messages.push({
      repo: one.repo,
      number: one.number,
      id: one.id,
      ref,
      ...said,
      at: Number.isFinite(Date.parse(one.at)) ? Math.floor(Date.parse(one.at) / 1000) : null,
      readBy: readBy?.by ?? null,
      note: readBy?.note ?? null,
    });
  }
  return messages.sort((a, b) => (a.at ?? 0) - (b.at ?? 0) || a.id - b.id);
}

const SPECIAL = new Set(["\\", "^", "$", ".", "|", "?", "*", "+", "(", ")", "[", "]", "{", "}"]);

export function literalStart(source: string): string {
  const escaped = source.replace(/^\^/, "");
  let out = "";
  for (let i = 0; i < escaped.length; i++) {
    const char = escaped[i];
    if (char === "\\") {
      out += escaped[++i] ?? "";
      continue;
    }
    if (SPECIAL.has(char)) break;
    out += char;
  }
  return out;
}
