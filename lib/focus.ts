import { KINDS, kindName } from "./kinds";
import { repoName } from "./queue";

export interface Focus {
  kind: string | null;
  product: string | null;
  setAt: string | null;
}

export const EMPTY_FOCUS = (): Focus => ({ kind: null, product: null, setAt: null });

export const isFocusKind = (value: unknown): value is string =>
  typeof value === "string" && KINDS.some((k) => k.key === value);

export const FOCUS_KIND_KEYS = KINDS.map((k) => k.key);

export interface FocusCard {
  repo: string;
  kind?: string | null;
  priority?: string | null;
}

export const hasFocus = (focus: Focus | null | undefined): boolean => Boolean(focus?.kind || focus?.product);

export const matchesFocus = (card: FocusCard, focus: Focus): boolean => {
  if (focus.kind && card.kind !== focus.kind) return false;
  if (focus.product && repoName(card.repo) !== focus.product) return false;
  return true;
};

export const focusLabel = (focus: Focus): string => [kindName(focus.kind), focus.product].filter(Boolean).join(" · ");

export function focusCards<T extends FocusCard>(cards: T[], focus: Focus | null | undefined) {
  if (!focus || !hasFocus(focus)) {
    return { active: false, label: "", shown: cards, outside: [] as T[] };
  }
  const shown: T[] = [];
  const outside: T[] = [];
  for (const card of cards) {
    if (card.priority === "P0" || matchesFocus(card, focus)) shown.push(card);
    else outside.push(card);
  }
  return { active: true, label: focusLabel(focus), shown, outside };
}

export const focusEmptyText = (label: string, outside: number) =>
  `Focused on ${label}: no open cards match. ${outside} ${outside === 1 ? "card waits" : "cards wait"} outside this focus.`;

export const focusCaption = (label: string, outside: number) =>
  `Only ${label} · ${outside} ${outside === 1 ? "card" : "cards"} outside this focus`;
