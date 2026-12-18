import { isRead, type MachineRecord } from "./snapshot";

export const CARD_START_ACTIONS = ["session", "hermes"] as const;

export type CardStartAction = (typeof CARD_START_ACTIONS)[number];

export interface CardStart {
  action?: CardStartAction;
  profile?: string;
  yolo?: boolean;
}

export interface CardStartConfig {
  action: CardStartAction;
  profile?: string;
  yolo: boolean;
}

export interface CardSession {
  repo: string;
  number: number;
  action: CardStartAction;
  name: string;
  at: number;
}

export const PROFILE_NAME = /^[\w.-]+$/;

export const CARD_REPO = /^[\w.-]+$/;

const ISSUE_URL = /github\.com\/([^/]+\/[^/]+)\/issues\/\d+/;

export function cardStartOf(value: unknown): CardStartConfig | null {
  if (value == null) return { action: "session", yolo: false };
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.action != null && raw.action !== "session" && raw.action !== "hermes") return null;
  if (raw.yolo != null && typeof raw.yolo !== "boolean") return null;
  if (raw.profile != null && (typeof raw.profile !== "string" || !PROFILE_NAME.test(raw.profile))) return null;
  const action = (raw.action as CardStartAction | undefined) ?? "session";
  if (action === "hermes" && typeof raw.profile !== "string") return null;
  return {
    action,
    yolo: raw.yolo === true,
    ...(typeof raw.profile === "string" ? { profile: raw.profile } : {}),
  };
}

export const cardStartLabel = (start: CardStartConfig | null) =>
  start?.action === "hermes" && start.profile ? `Start ${start.profile}` : "Start session";

export const cardSessionKey = (card: { repo: string; number: number }) => {
  if (!CARD_REPO.test(card.repo) || !Number.isInteger(card.number) || card.number < 1)
    throw new Error(`not a card: ${card.repo}#${card.number}`);
  return `card/${card.repo}#${card.number}`;
};

export function cardRef(card: { repo: string; number: number; url?: string | null }): string {
  if (!CARD_REPO.test(card.repo) || !Number.isInteger(card.number) || card.number < 1)
    throw new Error(`not a card: ${card.repo}#${card.number}`);
  const full = (card.url ?? "").match(ISSUE_URL)?.[1] ?? card.repo;
  if (!/^[\w.-]+(?:\/[\w.-]+)?$/.test(full)) throw new Error(`not a repo: ${full}`);
  return `${full}#${card.number}`;
}

export const cardStartPrompt = (card: { repo: string; number: number; url?: string | null }) =>
  `Work on card ${cardRef(card)}. Read the card and every comment, then implement it.`;

export function hermesArgs(profile: string, yolo: boolean, prompt: string): string[] {
  if (!PROFILE_NAME.test(profile)) throw new Error(`not a profile: ${profile}`);
  return ["hermes", "-p", profile, "chat", "-Q", "--accept-hooks", ...(yolo ? ["--yolo"] : []), "-q", prompt];
}

export interface ActiveCardSession {
  key: string;
  pane: string;
  session: CardSession;
}

export function activeCardSessions(
  sessions: Record<string, CardSession>,
  opens: Record<string, { pane?: string }>,
): ActiveCardSession[] {
  return Object.entries(sessions).flatMap(([key, session]) => {
    const pane = opens[key]?.pane;
    return pane ? [{ key, pane, session }] : [];
  });
}

export const activeCardSessionCards = (
  sessions: Record<string, CardSession>,
  opens: Record<string, { pane?: string }>,
): { repo: string; number: number }[] =>
  activeCardSessions(sessions, opens).map(({ session }) => ({ repo: session.repo, number: session.number }));

export function withCardSessions(
  machines: MachineRecord[],
  sessions: Record<string, CardSession>,
  opens: Record<string, { pane?: string }>,
  at: number,
): MachineRecord[] {
  const live = activeCardSessions(sessions, opens);
  if (!live.length || !machines.length) return machines;
  const target = machines.find((m) => m.local) ?? machines[0];
  return machines.map((machine) => {
    if (machine !== target || !isRead(machine)) return machine;
    const running = Array.isArray(machine.running) ? [...machine.running] : [];
    for (const { pane, session } of live) {
      const found = running.findIndex((row) => row?.pane === pane);
      if (found >= 0) {
        running[found] = { ...running[found], repo: session.repo, card: session.number, kind: "session" };
      } else {
        running.push({
          type: "agent",
          kind: "session",
          name: session.name,
          repo: session.repo,
          card: session.number,
          seconds: Math.max(0, at - session.at),
          tmux: true,
          pane,
        });
      }
    }
    return { ...machine, running };
  });
}
