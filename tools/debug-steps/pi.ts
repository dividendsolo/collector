import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DEBUG_PHASES, DEBUG_STEPS_ENV, debugPhaseAt, phaseMark } from "../../lib/debug-phases";

type Pi = { on: (event: string, handler: (event: any) => any) => void };

interface StepTimes {
  since: number;
  stepSince: number;
  pid: number;
}

export const INSTRUCTION = [
  "This session runs the diagnosing-bugs skill, and a Collector row shows which phase it is on.",
  `Open the first reply of each phase with one line \`[phase: <name>]\`, naming one of: ${DEBUG_PHASES.join(", ")}.`,
].join(" ");

export const advance = (at: number, text: string): number => {
  const phase = phaseMark(text);
  return phase ? Math.max(at, debugPhaseAt(phase)) : at;
};

export const stepText = (at: number, times: StepTimes): string =>
  JSON.stringify({
    step: DEBUG_PHASES[Math.min(Math.max(at, 0), DEBUG_PHASES.length - 1)],
    checks: DEBUG_PHASES,
    at,
    pid: times.pid,
    since: times.since,
    stepSince: times.stepSince,
  });

export const writeStep = (path: string, at: number, times: StepTimes): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, stepText(at, times));
};

const textOf = (message: any): string => {
  const content = message?.content;
  if (typeof content === "string") return content;
  return Array.isArray(content)
    ? content
        .filter((part: any) => part?.type === "text")
        .map((part: any) => String(part.text ?? ""))
        .join("\n")
    : "";
};

export default function collectorDebugSteps(pi: Pi) {
  const path = process.env[DEBUG_STEPS_ENV];
  if (!path) return;
  const now = () => Math.floor(Date.now() / 1000);
  const since = now();
  let at = 0;
  let stepSince = since;
  let asked = false;
  const publish = () => {
    try {
      writeStep(path, at, { since, stepSince, pid: process.pid });
    } catch {}
  };
  pi.on("before_agent_start", () => {
    if (asked) return;
    asked = true;
    publish();
    return { message: { customType: "collector-debug-steps", content: INSTRUCTION, display: false } };
  });
  pi.on("message_end", (event) => {
    if (event?.message?.role !== "assistant") return;
    const next = advance(at, textOf(event.message));
    if (next === at) return;
    at = next;
    stepSince = now();
    publish();
  });
}
