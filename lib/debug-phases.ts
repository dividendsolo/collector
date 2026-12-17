export const DEBUG_STEPS_ENV = "COLLECTOR_DEBUG_STEPS";

export const DEBUG_PHASES = [
  "Build a feedback loop",
  "Reproduce + minimise",
  "Hypothesise",
  "Instrument",
  "Fix + regression test",
  "Cleanup",
] as const;

export interface DebugStep {
  checks: string[];
  at: number;
}

const flat = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

const NAMES = new Map(DEBUG_PHASES.map((name) => [flat(name), name]));

export const debugPhase = (name: unknown): (typeof DEBUG_PHASES)[number] | null =>
  typeof name === "string" ? (NAMES.get(flat(name)) ?? null) : null;

export const debugPhaseAt = (name: unknown): number => {
  const phase = debugPhase(name);
  return phase ? DEBUG_PHASES.indexOf(phase) : -1;
};

const MARK = /\[phase:[ \t]*([^\]\n]*)\]/gi;

export function phaseMark(text: string): (typeof DEBUG_PHASES)[number] | null {
  let found: (typeof DEBUG_PHASES)[number] | null = null;
  for (const m of text.matchAll(MARK)) found = debugPhase(m[1]) ?? found;
  return found;
}

export const debugStep = (at: number): DebugStep => ({ checks: [...DEBUG_PHASES], at });
