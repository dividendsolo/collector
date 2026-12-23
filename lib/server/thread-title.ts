import type { LabelFailure } from "../snapshot";

const WHY_CHARS = 60;
const EXIT_CODE = /^script exited with code (\d+)$/i;

type Ref = { repo: string; number: number };

const cardOf = (card: Ref) => `${card.repo.split("/").pop()} #${card.number}`;

function short(why: string): string {
  const line = why.trim().split("\n")[0].replace(/\s+/g, " ").replace(/\.$/, "");
  return line.length > WHY_CHARS ? `${line.slice(0, WHY_CHARS - 1).trimEnd()}…` : line;
}

export const cardTitle = (card: Ref, doing: string) => `${cardOf(card)}: ${doing}`;

export const fixTitle = (what: string, why = "") => `${what}: debug and fix${short(why) ? `, ${short(why)}` : ""}`;

export function jobTitle(job: { name: string; last_status?: string | null; last_error?: string | null }): string {
  const error = (job.last_error ?? "").trim();
  const code = error.match(EXIT_CODE)?.[1];
  const status = job.last_status === "error" ? "" : (job.last_status ?? "");
  return fixTitle(job.name, code ? `exit ${code}` : error || status);
}

export const leftoverTitle = (card: Ref) => fixTitle(cardOf(card), "leftover process");

export const labelsTitle = (failures: Pick<LabelFailure, "repo" | "number" | "action">[]) => {
  const checks = failures.every((f) => f.action === "check");
  return failures.length === 1
    ? fixTitle(cardOf(failures[0]), checks ? "check failed" : "label didn't save")
    : fixTitle(`${failures.length} cards`, checks ? "checks failed" : "labels didn't save");
};
