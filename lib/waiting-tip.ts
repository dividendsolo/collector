import { FLOW_STATUSES } from "./flow";

export interface WaitingTip {
  title: string;
  text: string;
  facts: [string, string][];
}

export const statusMeaning = (lane: string): string => FLOW_STATUSES.find((s) => s.id === lane)?.tip ?? "";

export function waitingTip(t: {
  lane?: string | null;
  title?: string | null;
  reason?: { text?: string | null } | null;
}): WaitingTip {
  const lane = t.lane ?? "";
  const why = t.reason?.text || t.title || "";
  return {
    title: lane,
    text: statusMeaning(lane),
    facts: why ? [["Why", why]] : [],
  };
}
