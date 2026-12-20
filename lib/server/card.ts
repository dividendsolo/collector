import { queueFacts } from "../queue";
import { boardRows } from "./board";
import { readStoreCardFor, storeTip } from "./card-store";
import { config, productOrder, repoNames } from "./config";
import { ghCli } from "./gh";
import { once } from "./store";
import { cardText } from "./text";

const cards = once(
  "cards",
  () => new Map<string, { at: number; card: { title: string; text: string; url: string } }>(),
);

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
    const read = await ghCli<{ title: string; body?: string | null; url: string }>(
      ["issue", "view", String(number), "-R", name, "--json", "title,body,url"],
      { json: true, timeout: 20 },
    );
    if (read.ok) {
      const data = read.data;
      const found = { title: data.title, text: cardText(data.body || ""), url: data.url };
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
  const facts = queueFacts(boardRows() ?? [], { repo, number }, productOrder(cfg));
  return facts.length ? { ...found, facts } : found;
}
