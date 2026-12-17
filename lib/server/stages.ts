import fs from "node:fs";
import path from "node:path";
import { type Config, projectRepos, projectStage, stageProblemsAt, stageValue } from "./config";
import { ROOT, STAGES_EXAMPLE_PATH, STAGES_PATH } from "./paths";

const STAGE_FIELDS = ["name", "customers", "as_of", "cold"] as const;

const labelOf = (file: string) =>
  file === STAGES_PATH ? "stages.json" : file === STAGES_EXAMPLE_PATH ? "stages.example.json" : file;

export const stageSource = (root = ROOT): string => {
  const own = path.join(root, "stages.json");
  return fs.existsSync(own) ? own : path.join(root, "stages.example.json");
};

export interface StageFile {
  repos: Record<string, unknown> | null;
  why: string | null;
}

export function readStageFile(file = stageSource()): StageFile {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return { repos: null, why: null };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { repos: null, why: `${labelOf(file)} is not valid JSON: ${e instanceof Error ? e.message : e}` };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return { repos: null, why: `${labelOf(file)} is not a map of owner/repo to a stage object` };
  return { repos: raw as Record<string, unknown>, why: null };
}

const written = (v: unknown) => (v === undefined ? "nothing" : JSON.stringify(v));

export function stageDrift(cfg: unknown, repos: Record<string, unknown>, label = "stages.json"): string[] {
  const config = (cfg ?? {}) as Config;
  const out: string[] = [];
  for (const repo of [...new Set([...projectRepos(config), ...Object.keys(repos)])].sort()) {
    const mine = projectStage(config, repo);
    const theirs = stageValue(repos[repo]);
    if (!mine || !theirs) {
      if (mine) out.push(`${label} has no stage for ${repo}, and config.json has one`);
      else if (theirs) out.push(`${label} has a stage for ${repo}, and config.json has none`);
      continue;
    }
    for (const field of STAGE_FIELDS)
      if (mine[field] !== theirs[field])
        out.push(
          `${label}["${repo}"].${field} is ${written(theirs[field])}, and config.json's is ${written(mine[field])}`,
        );
  }
  return out;
}

export function stageFileProblems(cfg: unknown, file = STAGES_PATH): string[] {
  const read = readStageFile(file);
  if (read.why) return [read.why];
  if (!read.repos) return [];
  const label = labelOf(file);
  const out: string[] = [];
  for (const [repo, v] of Object.entries(read.repos)) out.push(...stageProblemsAt(`${label}["${repo}"]`, v));
  return [...out, ...stageDrift(cfg, read.repos, label)];
}
