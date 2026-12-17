export type ReplayRole = "build" | "review" | "split";

export interface RunName {
  role: ReplayRole;
  repo: string;
  card: number;
  wall: number | null;
}

const NAME = /^(build|review|split)-(.+?)-(\d+)-(?:(\d{8})-(\d{6})|(\d{6}))\.log$/;

function wallSeconds(day: string, clock: string): number | null {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(4, 6));
  const dayOfMonth = Number(day.slice(6, 8));
  const hour = Number(clock.slice(0, 2));
  const minute = Number(clock.slice(2, 4));
  const second = Number(clock.slice(4, 6));
  const when = new Date(Date.UTC(year, month - 1, dayOfMonth, hour, minute, second));
  const fits = when.getUTCFullYear() === year && when.getUTCMonth() === month - 1 && when.getUTCDate() === dayOfMonth;
  return fits ? Math.floor(when.getTime() / 1000) : null;
}

export function parseRunName(name: string): RunName | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const wall = m[4] ? wallSeconds(m[4], m[5]) : null;
  if (m[4] && wall === null) return null;
  return { role: m[1] as ReplayRole, repo: m[2], card: Number(m[3]), wall };
}

export interface ReplayRun {
  role: ReplayRole;
  repo: string;
  card: number;
  start: number | null;
  ended: number;
}

export function runFromFile(name: string, ended: number, offset: number): ReplayRun | null {
  const named = parseRunName(name);
  if (!named) return null;
  return {
    role: named.role,
    repo: named.repo,
    card: named.card,
    start: named.wall === null ? null : named.wall - offset,
    ended,
  };
}

export interface ReplaySlot {
  slot: string;
  role: "build" | "review";
  state: "held" | "free";
  repo?: string;
  card?: number;
  seconds?: number;
}

export interface ReplayMachine {
  name: string;
  replay: true;
  jobs: never[];
  crew: { paused: false; slots: ReplaySlot[] };
}

export interface ReplayFrame {
  at: number;
  machines: ReplayMachine[];
}

export interface ReplayPlan {
  frames: ReplayFrame[];
  unplaced: number;
  undated: number;
}

export interface ReplayWindow {
  day: string;
  from: number;
  to: number;
  frames: ReplayFrame[];
  machines: { name: string; why?: string }[];
  runs: number;
  unplaced: number;
  undated: number;
}

const SLOTS = [
  { slot: "build-1", role: "build" },
  { slot: "build-2", role: "build" },
  { slot: "review", role: "review" },
] as const;

type Event = { at: number; kind: "end" | "start"; machine: number; run: ReplayRun };

function hold(rows: (ReplayRun | null)[], run: ReplayRun): number {
  const at = SLOTS.findIndex((slot, index) => slot.role === run.role && !rows[index]);
  if (at >= 0) rows[at] = run;
  return at;
}

function release(rows: (ReplayRun | null)[], run: ReplayRun) {
  const at = rows.indexOf(run);
  if (at >= 0) rows[at] = null;
}

function frameAt(sources: { name: string }[], held: (ReplayRun | null)[][], at: number): ReplayFrame {
  return {
    at,
    machines: sources.map((source, machine) => ({
      name: source.name,
      replay: true,
      jobs: [],
      crew: {
        paused: false,
        slots: SLOTS.map((slot, index) => {
          const run = held[machine][index];
          return run
            ? {
                slot: slot.slot,
                role: slot.role,
                state: "held",
                repo: run.repo,
                card: run.card,
                seconds: Math.max(0, at - (run.start ?? at)),
              }
            : { slot: slot.slot, role: slot.role, state: "free" };
        }),
      },
    })),
  };
}

export function replayFrames(sources: { name: string; runs: ReplayRun[] }[], from: number, to: number): ReplayPlan {
  const held: (ReplayRun | null)[][] = sources.map(() => SLOTS.map(() => null));
  const events: Event[] = [];
  let unplaced = 0;
  let undated = 0;
  sources.forEach((source, machine) => {
    for (const run of source.runs) {
      if (run.role === "split") continue;
      if (run.start === null) {
        undated += 1;
        continue;
      }
      if (run.start >= to || run.ended <= from) continue;
      if (run.start < from) {
        if (hold(held[machine], run) < 0) unplaced += 1;
      } else {
        events.push({ at: run.start, kind: "start", machine, run });
      }
      if (run.ended <= to) events.push({ at: run.ended, kind: "end", machine, run });
    }
  });
  events.sort((a, b) => a.at - b.at || (a.kind === b.kind ? 0 : a.kind === "end" ? -1 : 1) || a.machine - b.machine);
  const frames = [frameAt(sources, held, from)];
  for (let index = 0; index < events.length; ) {
    const at = events[index].at;
    for (; index < events.length && events[index].at === at; index += 1) {
      const event = events[index];
      if (event.kind === "end") release(held[event.machine], event.run);
      else if (hold(held[event.machine], event.run) < 0) unplaced += 1;
    }
    frames.push(frameAt(sources, held, at));
  }
  return { frames, unplaced, undated };
}
