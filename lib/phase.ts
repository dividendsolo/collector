export const PHASE_OPTION = "@collector_phase";

export const PHASE_TEXT = {
  start: "reading the card",
  work: "triaging",
  wait: "waiting for you",
} as const;

export type Phase = keyof typeof PHASE_TEXT;

export const RESTING: Phase = "wait";

export const phaseOf = (value: string | undefined): Phase | null =>
  value && value in PHASE_TEXT ? (value as Phase) : null;
