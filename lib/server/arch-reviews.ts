import { isReviewDay, isReviewRepo } from "../arch-reviews";
import { config, machinesOf } from "./config";
import { collect } from "./machines";

export type ReviewRead = { html: string } | { status: 404 | 502; why: string };

export async function readReview(machineName: string, repo: string, day: string): Promise<ReviewRead> {
  const cfg = config();
  const machine = machinesOf(cfg).find((m) => m.name === machineName);
  if (!machine) return { status: 404, why: `config.json has no machine named ${machineName}` };
  const none = { status: 404 as const, why: `${machineName} has no architecture report of ${repo} on ${day}` };
  if (!isReviewRepo(repo) || !isReviewDay(day)) return none;
  const [row, error] = await collect(machine, cfg, ["arch-review", repo, day]);
  if (error) return { status: 502, why: `${machineName} could not be read: ${error}` };
  return typeof row?.html === "string" ? { html: row.html } : none;
}
