import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import postgres from "postgres";
import { type Lead, leadProposal } from "../lead-proposal";
import type { ProposalFields } from "../proposal-schema";
import { config } from "./config";
import { secret } from "./env";
import { onHost, shellQuote } from "./host";
import { STATE_DIR } from "./paths";
import { addProposal, listProposals } from "./proposals";
import { once } from "./store";
import { writeJson } from "./write-json";

const run = promisify(execFile);

export const LEADS_URL_ENV = "COLLECTOR_LEADS_URL";
export const LEADS_EVERY_S = 30;
export const LEADS_LIMIT = 100;
export const LEADS_MARK_PATH = path.join(STATE_DIR, "leads-synced.json");
export const LEADS_TIMEOUT_S = 10;
export const LEADS_END_TIMEOUT_S = 5;
export const NOTICE_FILE = "proposals.jsonl";
export const NOTICE_HOST_DIR = "~/.hermes/notices";
export const NOTICE_TIMEOUT_S = 15;

export const leadsUrl = (): string => secret(LEADS_URL_ENV).trim();

interface LeadsState {
  timer: NodeJS.Timeout | null;
  why: string | null;
}

const S = once<LeadsState>("leads", () => ({ timer: null, why: null }));

export const leadsWhy = (): string | null => S.why;

type Row = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const stamp = (value: unknown): string => {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  const at = new Date(text(value).replace(" ", "T"));
  return Number.isNaN(at.getTime()) ? "" : at.toISOString();
};

const dayOf = (value: unknown): string | null => {
  const raw = value instanceof Date ? value.toISOString().slice(0, 10) : text(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
};

export const leadOf = (row: Row): Lead | null => {
  const id = text(row.id);
  const at = stamp(row.createdAt);
  if (!id || !at) return null;
  return {
    id,
    at,
    name: text(row.name),
    email: text(row.email),
    message: text(row.message),
    project: text(row.project) || null,
    budget: text(row.budget) || null,
    decider: text(row.decider) || null,
    deadline: dayOf(row.deadline),
  };
};

export async function readLeads(): Promise<Lead[]> {
  const url = leadsUrl();
  if (!url) return [];
  const sql = postgres(url, {
    max: 1,
    prepare: false,
    connect_timeout: LEADS_TIMEOUT_S,
    idle_timeout: LEADS_TIMEOUT_S,
  });
  try {
    const rows = await sql.unsafe<Row[]>(
      `select id, name, email, message, "createdAt", project, budget, decider, deadline from leads order by "createdAt" desc limit ${LEADS_LIMIT}`,
    );
    return rows.map(leadOf).filter((one): one is Lead => one !== null);
  } finally {
    await sql.end({ timeout: LEADS_END_TIMEOUT_S });
  }
}

const markOf = (): string => {
  try {
    const held = JSON.parse(fs.readFileSync(LEADS_MARK_PATH, "utf8")) as { since?: unknown };
    const since = text(held?.since);
    return Number.isNaN(Date.parse(since)) ? "" : since;
  } catch {
    return "";
  }
};

const mark = (since: string): void => {
  fs.mkdirSync(path.dirname(LEADS_MARK_PATH), { recursive: true });
  writeJson(LEADS_MARK_PATH, { since });
};

export type NoticeLine = {
  at: string;
  href: string;
  key: string;
  level: string;
  text: string;
};

export const noticeLine = (input: ProposalFields): NoticeLine => ({
  at: new Date().toISOString(),
  key: `proposal:${input.lead_id ?? input.client}`,
  level: "info",
  text: `New proposal: ${input.client}, ${input.title}`,
  href: "#/proposals",
});

const appendLine = (line: NoticeLine): string =>
  `mkdir -p ${NOTICE_HOST_DIR} && printf '%s\\n' ${shellQuote(JSON.stringify(line))} >> ${NOTICE_HOST_DIR}/${NOTICE_FILE}`;

export const noticeCommand = (line: NoticeLine): string[] => onHost(["/bin/sh", "-c", appendLine(line)]);

export async function raiseNotice(input: ProposalFields): Promise<void> {
  const line = noticeLine(input);
  try {
    const dir = process.env.COLLECTOR_NOTICES_DIR;
    if (dir) {
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(path.join(dir, NOTICE_FILE), `${JSON.stringify(line)}\n`);
      return;
    }
    const [cmd, ...args] = noticeCommand(line);
    await run(cmd, args, { timeout: NOTICE_TIMEOUT_S * 1000 });
  } catch (e) {
    console.log(`[leads] the notice was not written: ${message(e)}`);
  }
}

async function addFresh(rows: Lead[]): Promise<ProposalFields[]> {
  const since = markOf();
  const newest =
    rows
      .map((one) => one.at)
      .sort()
      .at(-1) ?? "";
  if (!since) {
    mark(newest || new Date().toISOString());
    return [];
  }
  const known = new Set((await listProposals()).map((one) => one.lead_id).filter((id): id is string => Boolean(id)));
  const fresh = rows.filter((one) => one.at > since && !known.has(one.id)).sort((a, b) => a.at.localeCompare(b.at));
  const added: ProposalFields[] = [];
  for (const one of fresh) {
    const input = leadProposal(one, config().tier_prices);
    await addProposal(input);
    added.push(input);
    await raiseNotice(input);
  }
  if (newest > since) mark(newest);
  return added;
}

export async function syncLeads(read: () => Promise<Lead[]> = readLeads): Promise<ProposalFields[]> {
  let rows: Lead[];
  try {
    rows = await read();
  } catch (e) {
    S.why = `the leads read failed: ${message(e)}`;
    console.log(`[leads] ${S.why}`);
    return [];
  }
  try {
    const added = await addFresh(rows);
    S.why = null;
    if (added.length) console.log(`[leads] ${added.length} new proposal(s) from the Work with me form`);
    return added;
  } catch (e) {
    S.why = `a proposal was not added: ${message(e)}`;
    console.log(`[leads] ${S.why}`);
    return [];
  }
}

export function startLeadSync(): void {
  if (S.timer || !leadsUrl()) return;
  const loop = async () => {
    await syncLeads();
    S.timer = setTimeout(loop, LEADS_EVERY_S * 1000);
  };
  S.timer = setTimeout(loop, 0);
}
