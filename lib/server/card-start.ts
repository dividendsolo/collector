import { homedir } from "node:os";
import { type CardStartConfig, cardSessionKey, cardStartPrompt, hermesArgs } from "../card-start";
import { launchAgent, readAgentSetting } from "./agents";
import { recordCardSession } from "./card-sessions";
import { openPane, tmuxArgs } from "./debug-fix";
import { shellQuote } from "./host";
import { runText } from "./run";
import { cardTitle } from "./thread-title";

export interface CardTarget {
  repo: string;
  number: number;
  url?: string | null;
}

export function hermesTmuxArgs(profile: string, yolo: boolean, prompt: string, cwd = homedir()): string[] {
  const [program, ...rest] = hermesArgs(profile, yolo, prompt);
  const words = rest.map((arg) => (arg === "chat" || /^--?[\w-]+$/.test(arg) ? arg : shellQuote(arg))).join(" ");
  const command = `PATH="$HOME/.local/bin:$PATH"; exec ${program} ${words}`;
  return ["split-window", "-h", "-c", cwd, "-P", "-F", "#{pane_id}", "/bin/zsh", "-lc", command];
}

export const cardTmuxArgs = (start: CardStartConfig, prompt: string, cwd = homedir()): string[] =>
  start.action === "hermes" && start.profile
    ? hermesTmuxArgs(start.profile, start.yolo, prompt, cwd)
    : tmuxArgs(cwd, prompt);

export const cardStartName = (card: CardTarget, start: CardStartConfig) =>
  start.action === "hermes" && start.profile
    ? `${start.profile} · ${card.repo}#${card.number}`
    : `session ${card.repo}#${card.number}`;

export async function startCardPane(
  card: CardTarget,
  start: CardStartConfig,
  deps: {
    run?: typeof runText;
    record?: (session: Parameters<typeof recordCardSession>[0]) => unknown;
    now?: number;
  } = {},
): Promise<{ ok: true; pane: string } | { ok: false; why: string }> {
  const run = deps.run ?? runText;
  const key = cardSessionKey(card);
  const prompt = cardStartPrompt(card);
  const setting = readAgentSetting();
  const r =
    setting.agent || setting.where
      ? await launchAgent(prompt, homedir(), cardTitle(card, "start"))
      : await openPane(key, cardTmuxArgs(start, prompt), cardStartName(card, start), run);
  if (!r.ok) return r;
  const now = deps.now ?? Math.floor(Date.now() / 1000);
  (deps.record ?? recordCardSession)({
    repo: card.repo,
    number: card.number,
    action: start.action,
    name: start.action === "hermes" && start.profile ? start.profile : "Pi",
    at: now,
  });
  return r;
}
