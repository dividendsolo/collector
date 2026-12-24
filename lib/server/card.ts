import { queueFacts, repoName } from "../queue";
import { AGENT_STACK_ALL, statusSets } from "../statuses";
import { boardRows } from "./board";
import { readStoreCardFor, storeTip } from "./card-store";
import { config, productOrder, repoNames } from "./config";
import { ghCli } from "./gh";
import { once } from "./store";
import { cardText } from "./text";

type Tip = { title: string; text: string; url: string; status?: string; facts?: [string, string][] };

const cards = once("cards", () => new Map<string, { at: number; card: Tip }>());

type IssueView = { state?: string | null; labels?: { name?: string | null }[] | null };

export function issueStatus(issue: IssueView, cfg = config()): string | undefined {
  if (String(issue.state || "").toUpperCase() === "CLOSED") return "closed";
  const sets = statusSets(cfg);
  const known = new Set([
    ...AGENT_STACK_ALL,
    ...sets.waiting,
    ...sets.working,
    ...sets.done,
    ...(cfg.tickets?.each ?? []),
    ...(cfg.tickets?.all ?? []),
    ...Object.keys(cfg.board?.lanes ?? {}),
  ]);
  return (issue.labels ?? []).map((one) => one?.name ?? "").find((name) => known.has(name));
}

async function fromStore(repo: string, number: number) {
  try {
    const found = await readStoreCardFor(repo, number);
    return found ? storeTip(found.card) : null;
  } catch {
    return null;
  }
}

async function read(repo: string, number: number) {
  const key = `${repo}#${number}`;
  const hit = cards.get(key);
  if (hit && Date.now() - hit.at < 600_000) return hit.card;
  const stored = await fromStore(repo, number);
  if (stored) {
    cards.set(key, { at: Date.now(), card: stored });
    return stored;
  }
  for (const name of repoNames(config(), repo)) {
    const read = await ghCli<{
      title: string;
      body?: string | null;
      url: string;
      state?: string | null;
      labels?: { name?: string | null }[] | null;
    }>(["issue", "view", String(number), "-R", name, "--json", "title,body,url,state,labels"], {
      json: true,
      timeout: 20,
    });
    if (read.ok) {
      const data = read.data;
      const status = issueStatus(data);
      const found: Tip = {
        title: data.title,
        text: cardText(data.body || ""),
        url: data.url,
        ...(status ? { status } : {}),
      };
      cards.set(key, { at: Date.now(), card: found });
      return found;
    }
  }
  return null;
}

export async function card(repo: string, number: number) {
  const found = await read(repo, number);
  if (!found) return null;
  const cfg = config();
  const rows = boardRows() ?? [];
  const live = rows.find((r) => repoName(r.repo) === repoName(repo) && r.number === number);
  const status = live?.lane ?? found.status;
  const base: Tip = status ? { ...found, status } : found;
  const facts = queueFacts(rows, { repo, number }, productOrder(cfg));
  return facts.length ? { ...base, facts } : base;
}
