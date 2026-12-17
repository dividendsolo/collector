import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DEBUG_PHASES, type DebugStep, debugPhaseAt } from "../debug-phases";

const SEGMENT = /^[\w-][\w.-]*$/;

export const debugKey = (key: string): boolean => {
  const parts = key.split("/");
  return parts.length === 2 && parts.every((part) => SEGMENT.test(part) && part !== "..");
};

export const debugStepsDir = () =>
  process.env.COLLECTOR_DEBUG_STEPS_DIR || join(homedir(), ".hermes", "debug-fix", "steps");

export const debugStepsFile = (key: string, dir = debugStepsDir()): string | null =>
  debugKey(key) ? join(dir, `${key}.json`) : null;

const alive = (pid: unknown): boolean => {
  if (!Number.isInteger(pid) || (pid as number) < 1) return false;
  try {
    process.kill(pid as number, 0);
    return true;
  } catch {
    return false;
  }
};

const stepOf = (raw: string): any => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export function debugSteps(key: string, dir = debugStepsDir()): DebugStep | null {
  const file = debugStepsFile(key, dir);
  if (!file) return null;
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return null;
  }
  const step = stepOf(raw);
  if (!step || !alive(step.pid)) return null;
  const at = debugPhaseAt(step.step);
  return at < 0 ? null : { checks: [...DEBUG_PHASES], at };
}
