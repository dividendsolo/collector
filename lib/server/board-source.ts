import type { Blocker, Hold, Row } from "./board";
import { BLOCKED, type CardSource, type ReadUsage } from "./card-source";
import type { Board } from "./config";
import { ghGraphql } from "./gh";
import { expandHome } from "./paths";
import { run } from "./run";
import { type Comment, pickReason, type Reason } from "./text";

const WAITING_ON = /Waiting on:\**([^\n]*)/i;
const NOT_BEFORE_LINE = /Not before:[^\n]*/i;
const NOT_BEFORE = /Not before:\**\s*(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/i;
const NOT_BEFORE_TO = /->\s*\**\s*([a-z][a-z-]*)/i;
const NOT_BEFORE_WHY = /\((?:why:)?\s*([^)\n]*)\)/i;

export function parseHold(body: string | null | undefined, url: string): Hold | null {
  if (!body) return null;
  const [, owner, repo] = url.match(/github\.com\/([^/]+)\/([^/]+)\//) || [];
  const after: Hold["after"] = [];
  const waiting = body.match(WAITING_ON)?.[1].split("->")[0] || "";
  for (const m of waiting.matchAll(/(?:([\w.-]+)\/([\w.-]+))?#(\d+)/g)) {
    const o = m[1] || owner;
    const r = m[2] || repo;
    after.push({
      ref: r === repo ? `#${m[3]}` : `${r}#${m[3]}`,
      url: `https://github.com/${o}/${r}/issues/${m[3]}`,
    });
  }
  const line = body.match(NOT_BEFORE_LINE)?.[0] ?? "";
  const from = line.match(NOT_BEFORE)?.[1] ?? null;
  const time = line.match(NOT_BEFORE)?.[2] ?? null;
  const why = line.match(NOT_BEFORE_WHY)?.[1]?.trim() || null;
  const to = line.match(NOT_BEFORE_TO)?.[1] ?? null;
  return after.length || from ? { after, from, why, to, time } : null;
}

const ISSUE =
  "number title url body createdAt state repository{name} labels(first:30){nodes{name}} timelineItems(last:10,itemTypes:[LABELED_EVENT]){ nodes{ ... on LabeledEvent{ createdAt label{name} } } }";

export function enteredLane(node: any, lane: string): string {
  const times: string[] = (node?.timelineItems?.nodes || [])
    .filter((e: any) => e?.label?.name === lane && e.createdAt)
    .map((e: any) => e.createdAt);
  return times.sort().at(-1) ?? node.createdAt;
}
const SEARCH_PAGE = 40;

export const BOARD_QUERY = `query($q:String!,$s:String){ rateLimit{cost remaining resetAt} search(query:$q,type:ISSUE,first:${SEARCH_PAGE},after:$s){ pageInfo{hasNextPage endCursor} nodes{... on Issue{ ${ISSUE} }} } }`;

export function parseBoard(data: any, board: Board, lanes: Set<string>) {
  const rows: Row[] = [];
  const search = data?.search;
  for (const c of search?.nodes || []) {
    if (!c?.number || c.state !== "OPEN") continue;
    const labels: string[] = (c.labels?.nodes || []).map((l: any) => l.name);
    const lane = labels.find((l) => lanes.has(l));
    if (!lane) continue;
    const p = labels.filter((l) => l in (board.priorities || {})).sort()[0] ?? null;
    rows.push({
      repo: c.repository.name,
      number: c.number,
      title: c.title,
      url: c.url,
      lane,
      priority: p,
      created: c.createdAt,
      since: enteredLane(c, lane),
      labels,
    });
  }
  return {
    rows,
    searchNodes: search?.nodes?.length ?? 0,
    search: search?.pageInfo as { hasNextPage: boolean; endCursor: string } | undefined,
    cost: data?.rateLimit as { cost: number; remaining: number; resetAt: string } | undefined,
  };
}

export const looksLikeEmptyGlitch = (read: { searchNodes: number }, prev: Row[] | null) =>
  read.searchNodes === 0 && !!prev?.length;

export async function readCommand(cmd: string[], lanes: string[]): Promise<Row[]> {
  const out = await Promise.allSettled(
    lanes.map(async (slug) => {
      const [data, err] = await run(
        cmd.map((c) => expandHome(c.replace("{lane}", slug))),
        { timeout: 60 },
      );
      if (err) throw new Error(`${slug}: ${err}`);
      return (data || []).map(
        (t: any): Row => ({
          repo: t.repo,
          number: t.number,
          title: t.title,
          url: t.url,
          lane: slug,
          priority: t.priority ?? null,
          created: t.createdAt,
          labels: t.labels || [],
        }),
      );
    }),
  );
  const failed = out.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed) throw failed.reason;
  return out.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}

interface BoardResponse {
  data?: {
    search?: { nodes?: any[]; pageInfo?: { hasNextPage?: boolean; endCursor?: string } };
    rateLimit?: { cost: number; remaining: number; resetAt: string };
  };
  errors?: unknown;
}

async function gql(query: string, vars: Record<string, string>) {
  return ghGraphql<BoardResponse>(query, { vars, timeout: 30 });
}

interface BoardRead {
  rows: Row[];
  holds: Map<string, Hold | null>;
  cost: number;
  remaining: number | null;
  searchNodes: number;
}

async function readOnce(board: Board, lanes: Set<string>): Promise<BoardRead> {
  const q = (board.label_repos || []).map((r) => `repo:${r}`).join(" ");
  const rows: Row[] = [];
  const holds = new Map<string, Hold | null>();
  let cost = 0;
  let remaining: number | null = null;
  let searchNodes = 0;
  let search: string | null | undefined = q ? null : undefined;
  while (search !== undefined) {
    const vars: Record<string, string> = { q: `${q} is:issue is:open` };
    if (search) vars.s = search;
    const read = await gql(BOARD_QUERY, vars);
    if (!read.ok) throw new Error(read.error);
    const data = read.data;
    if (!data || data.errors) throw new Error(JSON.stringify(data?.errors ?? "no board answer").slice(0, 300));
    const page = parseBoard(data.data, board, lanes);
    rows.push(...page.rows);
    for (const c of data.data?.search?.nodes || []) if (c?.url) holds.set(c.url, parseHold(c.body, c.url));
    searchNodes += page.searchNodes;
    cost += page.cost?.cost ?? 1;
    remaining = page.cost?.remaining ?? remaining;
    search = page.search?.hasNextPage ? page.search.endCursor : undefined;
  }
  return { rows, holds, cost, remaining, searchNodes };
}

export function reasonQuery(rows: Row[]): string {
  const parts = rows.map((r, i) => {
    const m = r.url.match(/github\.com\/([^/]+)\/([^/]+)\/issues\/(\d+)/);
    if (!m) return "";
    return `i${i}: repository(owner:${JSON.stringify(m[1])},name:${JSON.stringify(m[2])}){ issue(number:${m[3]}){\n  comments(last:20){ nodes{ createdAt url body } }\n  timelineItems(last:20,itemTypes:[LABELED_EVENT]){ nodes{ ... on LabeledEvent{ createdAt label{name} } } } } }`;
  });
  return `query{ ${parts.join("\n")} }`;
}

export function reasonOf(issue: any, lane: string): Reason | null {
  const comments: Comment[] = issue?.comments?.nodes || [];
  const moved = (issue?.timelineItems?.nodes || [])
    .filter((e: any) => e?.label?.name === lane)
    .map((e: any) => e.createdAt as string);
  return pickReason(comments, moved);
}

export function blockerQuery(rows: Pick<Row, "url">[]): string {
  const parts = rows.map((r, i) => {
    const m = r.url.match(/github\.com\/([^/]+)\/([^/]+)\/issues\/(\d+)/);
    if (!m) return "";
    return `i${i}: repository(owner:${JSON.stringify(m[1])},name:${JSON.stringify(m[2])}){ issue(number:${m[3]}){\n  blockedBy(first:10){ nodes{ number state url repository{name} } } } }`;
  });
  return `query{ ${parts.join("\n")} }`;
}

export function blockersOf(issue: any): Blocker[] {
  const nodes: any[] = issue?.blockedBy?.nodes || [];
  const all = nodes
    .filter((n) => n?.number && n.repository?.name)
    .map((n) => ({ ref: `${n.repository.name}#${n.number}`, url: n.url as string, open: n.state === "OPEN" }));
  const open = all.filter((b) => b.open);
  return open.length ? open : all;
}

const ON_GITHUB = /^https:\/\/github\.com\//;
const BLOCKER_SECONDS = 60;
const blockerCache = new Map<string, { at: number; blockers: Blocker[] }>();

function withKnownBlockers(rows: Row[]): Row[] {
  for (const r of rows) if (r.lane === BLOCKED && ON_GITHUB.test(r.url)) r.blockers = blockerCache.get(r.url)?.blockers;
  return rows;
}

export interface BoardSourceOptions {
  board?: Board;
  command?: string[];
  commandLanes: string[];
  lanes: Set<string>;
  prev: Row[] | null;
}

export function boardSource(o: BoardSourceOptions): CardSource {
  const mine = new Set<string>();
  const holds = new Map<string, Hold | null>();
  let usage: ReadUsage | null = null;

  async function read(): Promise<Row[]> {
    usage = null;
    return withKnownBlockers(await readRows());
  }

  async function readRows(): Promise<Row[]> {
    if (!o.board) {
      const rows = o.command?.length ? await readCommand(o.command, o.commandLanes) : [];
      usage = { cost: 0, remaining: null };
      mine.clear();
      for (const r of rows) mine.add(r.url);
      return rows;
    }
    let read = await readOnce(o.board, o.lanes);
    let cost = 0;
    for (let tries = 1; tries < 3 && looksLikeEmptyGlitch(read, o.prev); tries++) {
      cost += read.cost;
      read = await readOnce(o.board, o.lanes);
    }
    cost += read.cost;
    usage = { cost, remaining: read.remaining };
    mine.clear();
    holds.clear();
    for (const r of read.rows) mine.add(r.url);
    for (const [url, hold] of read.holds) holds.set(url, hold);
    return read.rows;
  }

  async function readReasons(rows: Row[]): Promise<Map<string, Reason | null>> {
    const answer = new Map<string, Reason | null>();
    const want = rows.filter((r) => mine.has(r.url) && ON_GITHUB.test(r.url));
    for (let i = 0; i < want.length; i += 10) {
      const batch = want.slice(i, i + 10);
      const read = await ghGraphql<{ data?: Record<string, { issue?: unknown } | undefined> }>(reasonQuery(batch), {
        timeout: 30,
      });
      const data = read.ok ? read.data : undefined;
      batch.forEach((r, k) => {
        const issue = data?.data?.[`i${k}`]?.issue;
        if (issue || data) answer.set(r.url, issue ? reasonOf(issue, r.lane) : null);
      });
    }
    return answer;
  }

  async function readBlockers(rows: Row[]): Promise<Map<string, Blocker[]>> {
    const want = rows.filter((r) => mine.has(r.url) && ON_GITHUB.test(r.url));
    const stale = want.filter((r) => {
      const hit = blockerCache.get(r.url);
      return !hit || Date.now() - hit.at > BLOCKER_SECONDS * 1000;
    });
    for (let i = 0; i < stale.length; i += 10) {
      const batch = stale.slice(i, i + 10);
      const read = await ghGraphql<{ data?: Record<string, { issue?: unknown } | undefined> }>(blockerQuery(batch), {
        timeout: 30,
      });
      const body = read.ok ? read.data.data : undefined;
      if (!body) continue;
      batch.forEach((r, k) => {
        blockerCache.set(r.url, { at: Date.now(), blockers: blockersOf(body[`i${k}`]?.issue) });
      });
    }
    return new Map(want.map((r) => [r.url, blockerCache.get(r.url)?.blockers ?? r.blockers ?? []]));
  }

  return {
    rows: read,
    holds: (rows) => new Map(rows.filter((r) => mine.has(r.url)).map((r) => [r.url, holds.get(r.url) ?? null])),
    reasons: readReasons,
    blockers: readBlockers,
    usage: () => usage,
  };
}
