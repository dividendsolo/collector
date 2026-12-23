import fs from "node:fs";
import path from "node:path";
import { proposalRecord } from "../lib/proposal-schema";
import type { Proposal } from "../lib/proposals";
import { PROPOSALS_PATH } from "../lib/server/paths";
import { addProposal, listProposals } from "../lib/server/proposals-store";

const argOf = (name: string): string | null => {
  const at = process.argv.indexOf(name);
  return at === -1 ? null : (process.argv[at + 1] ?? null);
};

const slugOf = (client: string) =>
  client
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const file = path.resolve(argOf("--file") ?? PROPOSALS_PATH);
const briefs = argOf("--briefs");

const rowsOf = (): Proposal[] => {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    console.error(`[import] ${file}: ${(e as Error).message}`);
    process.exit(1);
  }
  if (!Array.isArray(raw)) {
    console.error(`[import] ${file} is not a list; nothing was written`);
    process.exit(1);
  }
  const rows = raw.flatMap((row) => {
    const one = proposalRecord.safeParse(row);
    return one.success ? [one.data as Proposal] : [];
  });
  if (rows.length < raw.length)
    console.error(`[import] ${file}: ${raw.length - rows.length} row(s) this page does not accept were left out`);
  return rows;
};

const briefNotes = (client: string): string | null => {
  if (!briefs) return null;
  const brief = path.join(path.resolve(briefs), `${slugOf(client)}-brief.md`);
  try {
    return fs.readFileSync(brief, "utf8");
  } catch {
    return null;
  }
};

const same = (a: Proposal, b: Proposal) => a.client === b.client && a.title === b.title;

const run = async () => {
  const rows = rowsOf();
  const held = await listProposals();
  let added = 0;
  for (const row of rows) {
    if (held.some((one) => same(one, row))) {
      console.log(`[import] kept ${row.client}: the store already holds it`);
      continue;
    }
    const notes = briefNotes(row.client);
    await addProposal({
      id: row.id,
      created_at: row.created_at,
      client: row.client,
      title: row.title,
      amount: row.amount,
      currency: row.currency,
      email: row.email,
      status: row.status,
      sent_at: row.sent_at,
      decided_at: row.decided_at,
      inquiry_at: null,
      notes: notes ?? row.notes,
      what: row.what,
      budget: row.budget,
      decides: row.decides,
      live_by: row.live_by,
      letter: row.letter,
      lead_id: row.lead_id,
    });

    added++;
    console.log(
      `[import] added ${row.client}${notes ? ` with its brief as the notes (${notes.trim().length} characters)` : ""}`,
    );
  }
  console.log(`[import] ${added} added, ${rows.length - added} already in the store; ${file} stays as the backup`);
};

run().catch((e: unknown) => {
  console.error(`[import] ${(e as Error).message}`);
  process.exit(1);
});
