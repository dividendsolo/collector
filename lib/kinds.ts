export type KindKey = "seo" | "growth" | "ui" | "security" | "infra" | "agents" | "idea";

export const KINDS: { key: KindKey; name: string; short: string }[] = [
  { key: "seo", name: "SEO and AI answers", short: "SEO" },
  { key: "growth", name: "Growth", short: "Growth" },
  { key: "ui", name: "UI and polish", short: "UI" },
  { key: "security", name: "Security", short: "Security" },
  { key: "infra", name: "Infrastructure", short: "Infra" },
  { key: "agents", name: "Agent stack", short: "Agents" },
  { key: "idea", name: "Ideas", short: "Ideas" },
];

const KEYS = new Set<string>(KINDS.map((k) => k.key));
const PREFIX = "area:";

export const kindName = (key: string | null | undefined) => KINDS.find((k) => k.key === key)?.name ?? null;

export function kindOf(labels: string[]): KindKey | null {
  const label = labels.find((l) => l.startsWith(PREFIX) && KEYS.has(l.slice(PREFIX.length)));
  return label ? (label.slice(PREFIX.length) as KindKey) : null;
}

export const kindOfCard = (card: { area?: string | null; labels: string[] }): KindKey | null =>
  card.area && KEYS.has(card.area) ? (card.area as KindKey) : kindOf(card.labels);

const shortRepo = (repo: string) => repo.split("/").pop() ?? repo;

export const cardKey = (repo: string, number: number) => `${shortRepo(repo)}#${number}`;

export function kindsByCard(rows: { repo: string; number: number; area?: string | null; labels: string[] }[]) {
  const out: Record<string, KindKey> = {};
  for (const r of rows) {
    const kind = kindOfCard(r);
    if (kind) out[cardKey(r.repo, r.number)] = kind;
  }
  return out;
}

export const kindClass = (kind: string | null | undefined) => (kindName(kind) ? `kind-${kind}` : undefined);

export function kindCounts(cards: { kind?: string | null }[]) {
  return KINDS.map((k) => ({ ...k, n: cards.filter((c) => c.kind === k.key).length })).filter((k) => k.n);
}

export const byKind = <T extends { kind?: string | null }>(cards: T[], kind: string | null) =>
  kind ? cards.filter((c) => c.kind === kind) : cards;
