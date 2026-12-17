export interface QueueCard {
  repo: string;
  number: number;
  lane: string;
  priority?: string | null;
  created?: string | null;
  since?: string | null;
  waitingSince?: string | null;
}

const STAGE: Record<string, number> = {
  "code-review": 0,
  "changes-requested": 1,
  "ready-for-agent": 2,
};

const PRIORITY_ORDER: Record<string, number> = { P0: 0, P1: 1, P2: 2 };

const PRIORITY_DEFAULT = 9;

export const repoName = (repo: string) => repo.split("/").pop() || repo;

export const queueKey = (repo: string, number: number) => `${repoName(repo)}#${number}`;

const rankOf = (priority?: string | null) => PRIORITY_ORDER[priority ?? ""] ?? PRIORITY_DEFAULT;

const productOf = (products: string[], repo: string) => {
  const at = products.findIndex((p) => repoName(p) === repoName(repo));
  return at === -1 ? products.length : at;
};

const waitOf = (card: QueueCard) => card.waitingSince || card.since || card.created || "";

export const queueLane = (lane: string) => STAGE[lane] !== undefined;

export function foremanQueue<T extends QueueCard>(cards: T[], products: string[] = []): T[] {
  return cards
    .filter((card) => queueLane(card.lane))
    .sort(
      (a, b) =>
        STAGE[a.lane] - STAGE[b.lane] ||
        rankOf(a.priority) - rankOf(b.priority) ||
        waitOf(a).localeCompare(waitOf(b)) ||
        productOf(products, a.repo) - productOf(products, b.repo) ||
        a.number - b.number,
    );
}

export const queuePositions = (cards: QueueCard[], products: string[] = []) =>
  new Map(foremanQueue(cards, products).map((card, i) => [queueKey(card.repo, card.number), i + 1]));

export function queuePosition(cards: QueueCard[], card: { repo: string; number: number }, products: string[] = []) {
  return queuePositions(cards, products).get(queueKey(card.repo, card.number)) ?? null;
}

export const queueFacts = (
  cards: QueueCard[],
  card: { repo: string; number: number },
  products: string[] = [],
): [string, string][] => {
  const position = queuePosition(cards, card, products);
  return position === null ? [] : [["Queue", `#${position} in the queue`]];
};
