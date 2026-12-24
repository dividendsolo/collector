import { clockTime } from "./clock";
import type { ReplayMachine } from "./crew-replay";
import { duration, schedule } from "./format";
import { providerIcon } from "./providers";
import type { Crew, CrewSlot, Gate, Job, JobRun, MachineRecord, ModelFallback, ModelSwitch, Running } from "./snapshot";
import { isSession, runName, SESSION_TIME } from "./work";

export type { ModelFallback, ModelSwitch } from "./snapshot";

export type PositionIcon = "builder" | "reviewer" | "foreman" | "crew" | "gate" | "bot" | "term";
export type CrewFigure = "builder" | "reviewer" | "verify" | "foreman";
export type CrewState = "working" | "waiting" | "free" | "idle" | "paused" | "unreachable";

export const POSITION_ICONS: Record<string, PositionIcon> = {
  "builder 1": "builder",
  "builder 2": "builder",
  reviewer: "reviewer",
  foreman: "foreman",
  "waiting crew": "crew",
  gate: "gate",
};

export interface GateParts {
  done: number;
  total: number;
}

export interface GateProgress {
  doing: string;
  checks: string[];
  at: number;
  groups: string[][];
  also: string[];
  parts?: GateParts;
}

export type CheckState = "done" | "now" | "next";

export const checkStates = (gate: GateProgress): CheckState[] =>
  gate.checks.map((c, i) => (i === gate.at || gate.also.includes(c) ? "now" : i < gate.at ? "done" : "next"));

export const gateGroups = (gate: GateProgress): { check: string; state: CheckState }[][] => {
  const states = checkStates(gate);
  const at = new Map(gate.checks.map((c, i) => [c, i]));
  return gate.groups.map((group) =>
    group.filter((c) => at.has(c)).map((c) => ({ check: c, state: states[at.get(c) as number] })),
  );
};

export const GATE_LABEL_PULSES = 2;

export const gateLabel = (gate: GateProgress, pulse: number): string => {
  const running = [gate.doing, ...gate.also.filter((c) => c !== gate.doing)];
  return running[Math.floor(pulse / GATE_LABEL_PULSES) % running.length];
};

const MODEL_REASONS: Record<string, string> = {
  "opus-build label": "triage marked the card hard (opus-build label)",
  "slow build before": "an earlier build of this card took over an hour (slow-build label)",
  kickback: "a reviewer sent the PR back, so a second try runs on Opus",
};

export const PROFILE_DEFAULT_REASON = "profile default";

const SWITCH_WORDS: Record<string, string> = {
  login: "refused the login",
  weekly: "hit its weekly usage limit",
  daily: "hit its 5-hour usage limit",
  limit: "hit its usage limit",
  rate: "was rate limited",
  credits: "ran out of credits",
};

const switchWords = (step: ModelSwitch): string =>
  step.cause === "error" && step.detail ? `failed with "${step.detail}"` : (SWITCH_WORDS[step.cause] ?? step.cause);

export const fallbackWords = (fallback: ModelFallback): string => {
  if (!fallback.steps.length) {
    return `UNEXPLAINED: this run should be on ${fallback.default}, and nothing recorded why it is not${fallback.log ? ` (${fallback.log})` : ""}`;
  }
  return fallback.steps
    .map((step, i) => {
      const who = i === 0 && step.from === fallback.default ? `the default model (${step.from})` : step.from;
      const at = i === 0 && step.at ? ` at ${clockTime(step.at * 1000)}` : "";
      return `${who} ${switchWords(step)}${at}`;
    })
    .join(", then ");
};

export const modelReasonWords = (reason: string): string => MODEL_REASONS[reason] ?? reason;

export type ModelWhyRow = {
  model?: string;
  profile?: string;
  modelReason?: string;
  modelFallback?: ModelFallback;
  crewModel?: string;
};

export const modelWhy = (r: ModelWhyRow): string | undefined => {
  const onCrewModel = Boolean(r.model && r.crewModel && r.model === r.crewModel);
  if (r.modelFallback) return fallbackWords(r.modelFallback);
  if (r.modelReason === PROFILE_DEFAULT_REASON) {
    if (!r.crewModel || onCrewModel) return undefined;
    return `${r.profile ? `${r.profile}'s profile` : "this slot's profile"} runs on ${r.model} by default`;
  }
  if (r.modelReason) return modelReasonWords(r.modelReason);
  if (!r.model || onCrewModel) return undefined;
  return r.crewModel
    ? `the step file gives no reason; this run is not on ${r.crewModel}, the crew's default`
    : "the step file gives no reason; this run is not on the crew's default model";
};

export const GATE_SECTIONS = 6;

export const gateSections = (parts: GateParts): { sections: number; filled: number } => {
  const sections = Math.min(parts.total, GATE_SECTIONS);
  return { sections, filled: Math.min(sections, Math.floor((parts.done / parts.total) * sections)) };
};

export const sectionStates = (parts: GateParts): CheckState[] => {
  const { sections, filled } = gateSections(parts);
  return Array.from({ length: sections }, (_, i) => (i < filled ? "done" : i === filled ? "now" : "next"));
};

const CHECK_WORDS: Record<CheckState, string> = { done: "done", now: "running now", next: "queued" };

export const gateItems = (gate: GateProgress): [string, string][] => {
  const states = checkStates(gate);
  const onDeck = states.lastIndexOf("now") + 1;
  return states.map((state, i) => [
    gate.checks[i],
    state === "now" && gate.parts && gate.checks[i] === gate.doing
      ? `${CHECK_WORDS[state]}, ${gate.parts.done} of ${gate.parts.total} done`
      : state === "next" && i === onDeck
        ? "on deck"
        : CHECK_WORDS[state],
  ]);
};

type GateSource = Partial<
  Pick<Gate, "checks" | "doing" | "at" | "groups" | "also" | "parts" | "repo" | "card" | "waitingForGate">
>;

const partsOf = (p: GateSource["parts"]): GateParts | undefined => {
  const done = p?.done;
  const total = p?.total;
  if (typeof done !== "number" || typeof total !== "number" || !Number.isInteger(done) || !Number.isInteger(total))
    return undefined;
  return total >= 1 && done >= 0 && done <= total ? { done, total } : undefined;
};

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((c): c is string => typeof c === "string") : []);

function gateOf(s: GateSource | undefined): GateProgress | undefined {
  if (!s) return undefined;
  const checks = strings(s.checks);
  if (!checks.length || typeof s.doing !== "string" || !s.doing) return undefined;
  const at =
    typeof s.at === "number" && Number.isInteger(s.at)
      ? Math.min(Math.max(s.at, 0), checks.length)
      : checks.indexOf(s.doing);
  const named = s.groups && typeof s.groups === "object" ? [strings(s.groups.code), strings(s.groups.features)] : [];
  const groups = named.filter((g) => g.length);
  const parts = partsOf(s.parts);
  return {
    doing: s.doing,
    checks,
    at: Math.max(at, 0),
    groups: groups.length ? groups : [checks],
    also: strings(s.also),
    ...(parts ? { parts } : {}),
  };
}

const batchCard = (s: GateSource | undefined): { repo: string; number: number } | undefined => {
  const repo = s?.repo;
  const card = s?.card;
  return typeof repo === "string" && repo && typeof card === "number" && Number.isInteger(card)
    ? { repo, number: card }
    : undefined;
};

const batchSeconds = (at: number | undefined, nowMs: number): number | undefined =>
  typeof at === "number" ? Math.max(0, nowMs / 1000 - at) : undefined;

function batchNow(
  s: Crew["waiting"] | undefined,
  nowMs: number,
): Pick<CrewRow, "now" | "card" | "elapsed" | "seconds" | "step" | "gate" | "batch" | "batchSeconds"> | null {
  const gate = gateOf(s);
  const card = batchCard(s);
  if (!gate || !card) return null;
  const word = typeof s?.step === "string" && s.step ? s.step : gate.doing;
  const seconds = batchSeconds(s?.stepSince ?? s?.since, nowMs);
  const elapsed = duration(seconds ?? 0);
  return {
    now: `${word} ${card.repo}#${card.number} | ${elapsed}`,
    card,
    elapsed,
    ...(seconds === undefined ? {} : { seconds }),
    step: word,
    gate,
    batch: true,
    ...(typeof s?.since === "number" ? { batchSeconds: batchSeconds(s.since, nowMs) } : {}),
  };
}

export interface CrewRow {
  key: string;
  machine: string;
  position: string;
  icon: PositionIcon;
  figure: CrewFigure;
  tip: string;
  filledBy: string;
  now: string;
  nowTitle?: string;
  state: CrewState;
  number?: string;
  reason?: string;
  card?: { repo: string; number: number };
  elapsed?: string;
  seconds?: number;
  stepSeconds?: number;
  step?: string;
  gate?: GateProgress;
  batch?: boolean;
  batchSeconds?: number;
  profile?: string;
  model?: string;
  provider?: string;
  modelReason?: string;
  modelFallback?: ModelFallback;
  runWait?: { on: string; why?: string | null; until: number };
  queued?: QueuedGate[];
  saidAt?: number;
  doing?: string;
  cadence?: string;
  wait?: boolean;
  last?: string;
  next?: string;
  session?: boolean;
  providerIcon?: string;
}

const SLOT_NAMES: Record<string, string> = { "build-1": "builder 1", "build-2": "builder 2", review: "reviewer" };
const SLOT_NUMBERS: Record<string, string> = { "builder 1": "1", "builder 2": "2" };
const FIGURES: Record<string, CrewFigure> = {
  "builder 1": "builder",
  "builder 2": "builder",
  reviewer: "reviewer",
  foreman: "foreman",
  gate: "verify",
};
const TIPS = {
  build: "Builds one card at a time, in the builder profile of that card's repo.",
  review: "Reviews one pull request at a time, in the reviewer profile of that card's repo.",
  foreman: "Picks the next card on every tick and starts a builder or reviewer in a free slot.",
  session: "An interactive session you are driving yourself. It belongs to no slot and takes no card off the board.",
  waiting: "Checks the cards that wait on you and moves the ones that do not belong in their waiting status.",
  verify: "The builder is done. The verify gate runs the card's own checks on its branch, apart from the build slots.",
  merge: "The reviewer approved the PR. The foreman merges it through CI.",
  gate: "The verify gate runs the card's own checks on its branch, apart from the build slots.",
  queued: "These runs sleep in the gate lock until the running gate on their repo frees it. They run nothing.",
};
const FOREMAN_STEPS: Record<string, keyof typeof TIPS> = { verifying: "verify", merging: "merge" };

const cadence = (job: Job) =>
  /^every 60m$/i.test(job.schedule_raw || "") ? "hourly" : schedule(job.schedule_raw || job.schedule);
const filled = (job: Job) => `${job.agent ? "agent" : "script"}, ${cadence(job)}`;
const clock = (when: string) => clockTime(when, { hour: "numeric", minute: "2-digit" });
const times = (job: Job | undefined): Pick<CrewRow, "last" | "next"> => ({
  ...(job?.last_run_at ? { last: clock(job.last_run_at) } : {}),
  ...(job?.next_run_at ? { next: clock(job.next_run_at) } : {}),
});
const lastNext = (job: Job | undefined) => {
  const parts = [
    job?.last_run_at ? `last ${clock(job.last_run_at)}` : null,
    job?.next_run_at ? `next ${clock(job.next_run_at)}` : null,
  ].filter(Boolean);
  if (parts.length) return parts.join(" | ");
  return job?.schedule ? `runs ${job.schedule}` : "no run yet";
};

const liveRun = (job: Job): JobRun | null => {
  const run = Array.isArray(job.runs) ? job.runs[0] : null;
  return run && !run.finished && (run.status === "running" || run.status === "claimed") ? run : null;
};

const runElapsed = (run: JobRun, nowMs: number): string | null => {
  const at = Date.parse(run.at ?? "");
  return Number.isFinite(at) ? duration(Math.max(0, (nowMs - at) / 1000)) : null;
};

const FOREMAN_QUIET_S = 5 * 60;

const SAID_CARD = /\b([a-z0-9][a-z0-9-]*)#(\d+)\b/;

export const saidCard = (said: string): { repo: string; number: number } | null => {
  const hit = SAID_CARD.exec(said);
  return hit ? { repo: hit[1], number: Number(hit[2]) } : null;
};

export const saidWithoutCard = (said: string): string =>
  said
    .replace(SAID_CARD, "")
    .replace(/\s{2,}/g, " ")
    .trim();

const SAID_NOTES: [RegExp, string][] = [
  [/lease ran out or another machine holds it/i, "claim lost, back on the board"],
  [/another machine holds it, or the card moved/i, "held elsewhere, no run"],
  [/the store did not answer/i, "card store silent"],
  [/no open PR names/i, "no open PR"],
  [/rate limit/i, "GitHub rate limit"],
];

export const saidNote = (said: string): string => {
  const hit = SAID_NOTES.find(([re]) => re.test(said));
  if (hit) return hit[1];
  const head = saidWithoutCard(said).split(";")[0];
  return (
    head
      .replace(/^[a-z]+\s*:?\s*/i, "")
      .replace(/^\(([^)]*)\)\s*:?\s*/, "$1 ")
      .trim() || head.trim()
  );
};

function foremanSaid(
  foreman: Crew["foreman"] | undefined,
  nowMs: number,
): { now: string; quiet: boolean; doing?: string } | null {
  if (typeof foreman?.at !== "number") return null;
  const doing = typeof foreman.now === "string" && foreman.now ? foreman.now : undefined;
  if (nowMs / 1000 - foreman.at > FOREMAN_QUIET_S)
    return { now: `no word since ${clock(new Date(foreman.at * 1000).toISOString())}`, quiet: true };
  return { now: foreman.doing || "working", quiet: false, ...(doing ? { doing } : {}) };
}

function ghWait(pauses: Crew["gh"] | undefined, nowMs: number): string | null {
  const live = (Array.isArray(pauses) ? pauses : []).filter(
    (p) => typeof p?.until === "number" && p.until * 1000 > nowMs,
  );
  if (!live.length) return null;
  const until = Math.max(...live.map((p) => p.until));
  return `waiting on GitHub (rate limit), back at ${clock(new Date(until * 1000).toISOString())}`;
}

export function ticking(seconds: number, since: number): string {
  const s = Math.max(0, Math.floor(seconds + since));
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")} min`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const GATE_AMBER_SECONDS = 15 * 60;
export const GATE_RED_SECONDS = 30 * 60;

export const gateTone = (seconds: number, since = 0): "" | "amber" | "red" => {
  const s = Math.max(0, seconds + since);
  return s >= GATE_RED_SECONDS ? "red" : s >= GATE_AMBER_SECONDS ? "amber" : "";
};

export const RUN_AMBER_SECONDS = 30 * 60;
export const RUN_RED_SECONDS = 2 * 60 * 60;

export const runTone = (seconds: number, since = 0): "" | "amber" | "red" => {
  const s = Math.max(0, seconds + since);
  return s >= RUN_RED_SECONDS ? "red" : s >= RUN_AMBER_SECONDS ? "amber" : "";
};

const RUN_ICONS: ReadonlySet<string> = new Set(["builder", "reviewer", "crew"]);

export const crewTone = (row: Pick<CrewRow, "icon" | "seconds">, since = 0): "" | "amber" | "red" => {
  if (row.seconds == null) return "";
  if (row.icon === "gate") return gateTone(row.seconds, since);
  return RUN_ICONS.has(row.icon) ? runTone(row.seconds, since) : "";
};

export function tickingShort(seconds: number, since: number): string {
  const s = Math.max(0, Math.floor(seconds + since));
  if (s >= 3600) return `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const SLOT_WORDS: Record<string, string> = { build: "building", review: "reviewing", triage: "triaging" };

function slotNow(
  s: CrewSlot,
  paused: boolean,
): Pick<CrewRow, "now" | "nowTitle" | "card" | "elapsed" | "step" | "seconds" | "gate"> {
  if (paused) return { now: "paused" };
  if (s.state !== "held")
    return { now: "☕ getting coffee", nowTitle: "Not really getting coffee: waiting for a card." };
  if (!s.repo || s.card == null) return { now: s.step || "foreman: claiming a card" };
  const elapsed = duration(s.seconds || 0);
  const named = typeof s.step === "string" && s.step ? s.step : SLOT_WORDS[s.role] || "starting";
  const step = s.waitingForGate ? "waiting for the gate" : named;
  const stepSeconds = typeof s.stepSeconds === "number" ? s.stepSeconds : undefined;
  return {
    now: `${step ? `${step} ` : ""}${s.repo}#${s.card} | ${elapsed}`,
    card: { repo: s.repo, number: s.card },
    elapsed,
    seconds: s.seconds || 0,
    ...(stepSeconds != null ? { stepSeconds } : {}),
    ...(step ? { step } : {}),
  };
}

export interface QueuedGate {
  key: string;
  card: { repo: string; number: number };
  seconds: number;
  elapsed: string;
}

export const waitingForGate = (g: GateSource): boolean => !gateOf(g) && g?.waitingForGate === true;

export const queuedGate = (machine: string, g: Gate): QueuedGate => {
  const seconds = typeof g.seconds === "number" ? Math.max(0, g.seconds) : 0;
  return {
    key: `${machine}-queued-${g.repo}-${g.card}`,
    card: { repo: g.repo, number: g.card },
    seconds,
    elapsed: duration(seconds),
  };
};

export const queuedNow = (queued: QueuedGate[]): Pick<CrewRow, "now" | "card" | "elapsed" | "seconds" | "step"> => {
  const longest = queued.reduce((a, b) => (b.seconds > a.seconds ? b : a), queued[0]);
  const word = "waiting for the gate";
  return {
    now: `${word} ${longest.card.repo}#${longest.card.number} | ${longest.elapsed}`,
    card: longest.card,
    elapsed: longest.elapsed,
    seconds: longest.seconds,
    step: word,
  };
};

function gateNow(g: Gate): Pick<CrewRow, "now" | "card" | "elapsed" | "seconds" | "step" | "gate"> {
  const gate = gateOf(g);
  const seconds = typeof g.seconds === "number" ? Math.max(0, g.seconds) : 0;
  const elapsed = duration(seconds);
  const word = gate ? `gate: ${gate.doing}` : g.waitingForGate ? "waiting for the gate" : "verifying";
  return {
    now: `${word} ${g.repo}#${g.card} | ${elapsed}`,
    card: { repo: g.repo, number: g.card },
    elapsed,
    seconds,
    step: word,
    ...(gate ? { gate } : {}),
  };
}

type CrewLike = Pick<Crew, "paused" | "slots"> & Partial<Omit<Crew, "paused" | "slots">>;
export type CrewMachine = MachineRecord | ReplayMachine;

function machineRows(m: CrewMachine, nowMs: number): CrewRow[] {
  const replay = "replay" in m && m.replay === true;
  const error = "error" in m ? m.error : null;
  const down = Boolean(error);
  const crew: CrewLike | null | undefined = "crew" in m ? m.crew : undefined;
  if (!crew && !down) return [];
  const jobs: Job[] = "jobs" in m && Array.isArray(m.jobs) ? m.jobs : [];
  const name = m.name;
  const launchd = (j: Job) => j.scheduler === "launchd";
  const foreman = jobs.find((j) => j.name === "foreman" && (j.profile === "default" || launchd(j)));
  const waitingProfile = typeof crew?.waiting_profile === "string" ? crew.waiting_profile : null;
  const waiting = waitingProfile
    ? jobs.find((j) => j.profile === waitingProfile || (launchd(j) && j.name === waitingProfile))
    : undefined;
  const row = (
    position: string,
    tip: string,
    filledBy: string,
    state: CrewState,
    content: Pick<CrewRow, "now" | "nowTitle" | "card" | "elapsed" | "step" | "seconds" | "gate">,
  ): CrewRow => ({
    key: `${name}-${position}`,
    machine: name,
    position,
    icon: POSITION_ICONS[position] ?? "bot",
    figure: FIGURES[position] ?? "builder",
    tip,
    filledBy,
    state,
    ...(down ? { reason: String(error) } : {}),
    ...(down ? { now: "unreachable" } : content),
  });
  const profileOf = (s: CrewSlot) => (s.state === "held" && s.profile && !down ? s.profile : undefined);
  const heldText = (s: CrewSlot, field: "model" | "provider" | "modelReason") =>
    s.state === "held" && !down && typeof s[field] === "string" && s[field] ? s[field] : undefined;
  const rows = (crew?.slots || []).map((s) => {
    const position = SLOT_NAMES[s.slot] || s.slot;
    const paused = Boolean(crew?.paused);
    const held = s.state === "held" && !down;
    const foremanStep = typeof s.step === "string" && s.step in FOREMAN_STEPS ? FOREMAN_STEPS[s.step] : undefined;
    const handedToForeman = held && foremanStep !== undefined;
    const number = SLOT_NUMBERS[position];
    const profile = profileOf(s);
    const model = heldText(s, "model");
    const provider = heldText(s, "provider");
    const modelReason = heldText(s, "modelReason");
    return {
      ...row(
        position,
        handedToForeman ? TIPS[foremanStep] : TIPS[s.role === "review" ? "review" : "build"],
        held && s.profile ? `agent, ${s.profile}` : "agent",
        down ? "unreachable" : paused ? "paused" : !held ? "free" : handedToForeman ? "waiting" : "working",
        slotNow(s, paused),
      ),
      key: `${name}-${s.slot}`,
      ...(number ? { number } : {}),
      ...(s.step === "verifying" && !down ? { figure: "verify" as CrewFigure } : {}),
      ...(profile ? { profile } : {}),
      ...(model ? { model } : {}),
      ...(provider ? { provider } : {}),
      ...(modelReason ? { modelReason } : {}),
      ...(held && s.modelFallback && typeof s.modelFallback === "object" ? { modelFallback: s.modelFallback } : {}),
      ...(held && s.wait && typeof s.wait.on === "string" && typeof s.wait.until === "number"
        ? { runWait: s.wait }
        : {}),
    };
  });
  const gh = down ? null : ghWait(crew?.gh, nowMs);
  const gates =
    down || !Array.isArray(crew?.gates)
      ? []
      : crew.gates.filter((g) => g && typeof g.repo === "string" && Number.isInteger(g.card));
  const running = gates.filter((g) => !waitingForGate(g));
  const queued: QueuedGate[] = gates
    .filter(waitingForGate)
    .map((g) => queuedGate(name, g))
    .sort((a, b) => b.seconds - a.seconds);
  running.forEach((g, i) => {
    rows.push({
      ...row("gate", TIPS.gate, "script", "working", gateNow(g)),
      key: `${name}-gate-${g.repo}-${g.card}`,
      ...(i === 0 && queued.length ? { queued } : {}),
    });
  });
  if (!running.length && queued.length)
    rows.push({
      ...row("gate", TIPS.queued, "script", "working", queuedNow(queued)),
      key: `${name}-gate-queued`,
      wait: true,
      queued,
    });
  const said = down || gh ? null : foremanSaid(crew?.foreman, nowMs);
  if (foreman || said || replay || (down && !crew))
    rows.push({
      ...row(
        "foreman",
        TIPS.foreman,
        foreman && !said ? filled(foreman) : "script",
        down ? "unreachable" : crew?.paused ? "paused" : "idle",
        { now: replay ? "replay" : (gh ?? said?.now ?? lastNext(foreman)) },
      ),
      ...(gh || said?.quiet ? { wait: true } : {}),
      ...(said && !said.quiet && typeof crew?.foreman?.at === "number"
        ? { saidAt: Math.max(0, nowMs / 1000 - crew.foreman.at) }
        : {}),
      ...(said?.doing ? { doing: said.doing } : {}),
      ...(replay || gh || (said && !said.quiet) ? {} : times(foreman)),
    });
  if (waiting) {
    const run = down ? null : liveRun(waiting);
    const launchdRunning = !down && waiting.state === "running";
    const startedAt = launchdRunning && waiting.last_run_at ? Date.parse(waiting.last_run_at) : Number.NaN;
    const elapsed = run
      ? runElapsed(run, nowMs)
      : Number.isFinite(startedAt)
        ? duration(Math.max(0, (nowMs - startedAt) / 1000))
        : null;
    const batch = down ? null : batchNow(crew?.waiting, nowMs);
    const active = Boolean(batch || run || launchdRunning);
    rows.push({
      ...row(
        "waiting crew",
        TIPS.waiting,
        filled(waiting),
        down ? "unreachable" : active ? "working" : "idle",
        batch ?? {
          now: active
            ? `${typeof crew?.waiting?.doing === "string" && crew.waiting.doing ? crew.waiting.doing : "checking the waiting cards"}${elapsed ? ` | ${elapsed}` : ""}`
            : lastNext(waiting),
        },
      ),
      ...(batch && waitingProfile ? { profile: waitingProfile } : {}),
      ...(batch && crew?.waiting?.model ? { model: crew.waiting.model } : {}),
      ...(batch && crew?.waiting?.provider ? { provider: crew.waiting.provider } : {}),
      ...(batch && crew?.waiting?.modelReason ? { modelReason: crew.waiting.modelReason } : {}),
      ...(batch || run ? {} : times(waiting)),
    });
  }
  return rows;
}

const SESSION_BAND = 4;

const ROLE_ORDER: Record<string, number> = { foreman: 0, builder: 1, gate: 2, reviewer: 3, crew: 4, term: 5, bot: 6 };

function sessionRows(m: CrewMachine): CrewRow[] {
  const running: Running[] = "running" in m && Array.isArray(m.running) ? m.running : [];
  return running
    .filter((r) => isSession(r))
    .map((r, i) => ({
      key: `${m.name}-session-${i}`,
      machine: m.name,
      position: runName(r),
      icon: "term" as PositionIcon,
      figure: "builder" as CrewFigure,
      tip: TIPS.session,
      filledBy: "you",
      now: `${runName(r)} | ${SESSION_TIME}`,
      state: "working" as CrewState,
      session: true,
      ...(r.repo && r.card != null ? { card: { repo: r.repo, number: r.card } } : {}),
      providerIcon: providerIcon(r.provider),
      ...(r.model ? { model: r.model } : {}),
      ...(r.provider ? { provider: r.provider } : {}),
    }));
}

export const crewRows = (machines: CrewMachine[], nowMs = Date.now()): CrewRow[] => {
  const rows = machines.flatMap((m) => [...machineRows(m, nowMs), ...sessionRows(m)]);
  const band = (r: CrewRow) => {
    if (r.session) return SESSION_BAND;
    if (r.position === "waiting crew") return SESSION_BAND - 1;
    return 0;
  };
  const kind = (r: CrewRow) => ROLE_ORDER[r.icon] ?? ROLE_ORDER.bot;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => band(a.row) - band(b.row) || kind(a.row) - kind(b.row) || a.index - b.index)
    .map(({ row }) => row);
};

export interface CrewHandoff {
  key: string;
  machine: string;
  slot: string;
  card: { repo: string; number: number };
  previous: { repo: string; number: number } | null;
}

const handoffCard = (slot: CrewSlot | undefined): { repo: string; number: number } | null =>
  slot?.state === "held" && typeof slot.repo === "string" && slot.repo && typeof slot.card === "number"
    ? { repo: slot.repo, number: slot.card }
    : null;

const handoffSlots = (machine: CrewMachine | undefined): CrewSlot[] => {
  const crew = machine && "crew" in machine ? machine.crew : null;
  return crew && Array.isArray(crew.slots) ? crew.slots : [];
};

const sameCard = (a: { repo: string; number: number }, b: { repo: string; number: number }) =>
  a.repo === b.repo && a.number === b.number;

export interface CrewExit {
  key: string;
  machine: string;
  slot: string;
  card: { repo: string; number: number };
}

const cardKey = (card: { repo: string; number: number }) => `${card.repo}#${card.number}`;

const comparable = (machine: CrewMachine | undefined) =>
  typeof machine?.name === "string" &&
  Boolean(machine.name) &&
  !("error" in machine && machine.error) &&
  Boolean("crew" in machine && machine.crew);

export function crewChanges(
  previous: CrewMachine[] | null | undefined,
  next: CrewMachine[],
): { handoffs: CrewHandoff[]; exits: CrewExit[] } {
  const handoffs: CrewHandoff[] = [];
  const exits: CrewExit[] = [];
  if (!previous?.length) return { handoffs, exits };
  const machines = Array.isArray(next) ? next : [];
  const before = new Map<string, CrewMachine>(previous.map((machine) => [machine.name, machine]));
  const present = new Set<string>();
  for (const machine of machines)
    for (const slot of handoffSlots(machine)) {
      const card = handoffCard(slot);
      if (card) present.add(cardKey(card));
    }
  for (const machine of machines) {
    const was = before.get(machine.name);
    if (!comparable(machine) || !comparable(was)) continue;
    const previousSlots = new Map<string, CrewSlot>(handoffSlots(was).map((slot) => [slot.slot, slot]));
    const nextSlots = new Map<string, CrewSlot>(handoffSlots(machine).map((slot) => [slot.slot, slot]));
    for (const slot of handoffSlots(machine)) {
      const card = handoffCard(slot);
      if (!card) continue;
      const previousCard = handoffCard(previousSlots.get(slot.slot));
      if (previousCard && sameCard(previousCard, card)) continue;
      handoffs.push({
        key: `${machine.name}-${slot.slot}`,
        machine: machine.name,
        slot: slot.slot,
        card,
        previous: previousCard,
      });
    }
    for (const slot of handoffSlots(was)) {
      const card = handoffCard(slot);
      if (!card || handoffCard(nextSlots.get(slot.slot)) || present.has(cardKey(card))) continue;
      exits.push({ key: `${machine.name}-${slot.slot}`, machine: machine.name, slot: slot.slot, card });
    }
  }
  return { handoffs, exits };
}

export const leavingRows = (rows: CrewRow[], exits: CrewExit[]): CrewRow[] =>
  rows.map((row) => {
    const exit = exits.find((leaving) => leaving.key === row.key);
    return exit && row.state === "free" ? { ...row, state: "working", card: exit.card } : row;
  });

export const landExit = (exits: CrewExit[], key: string): CrewExit[] => exits.filter((exit) => exit.key !== key);

export const HANDOFF_STAGGER_MS = 70;
export const HANDOFF_MAX_STEPS = 3;

export const handoffDelay = (index: number): number =>
  Math.min(Math.max(index, 0), HANDOFF_MAX_STEPS) * HANDOFF_STAGGER_MS;

export type HandoffFlight = CrewHandoff & { delay: number };

export const handoffFlights = (handoffs: CrewHandoff[]): HandoffFlight[] =>
  handoffs.map((handoff, index) => ({ ...handoff, delay: handoffDelay(index) }));

export const landFlight = (flights: HandoffFlight[], key: string): HandoffFlight[] =>
  flights.filter((flight) => flight.key !== key);

export function foremanFigureKey(rows: CrewRow[], machine: string): string | null {
  const foremen = rows.filter((row) => row.machine === machine && row.position === "foreman");
  const idle = foremen.find((row) => !row.card);
  return (idle ?? foremen[0])?.key ?? null;
}

const FIGURE_RANK: Record<string, number> = { verifying: 1, reviewing: 2, merging: 3 };

const figureRank = (row: CrewRow) => {
  if (row.state === "free") return 4;
  if (row.position === "gate") return 1;
  if (row.state === "working" && row.step && FIGURE_RANK[row.step] !== undefined) return FIGURE_RANK[row.step];
  return row.state === "working" ? 0 : 3;
};

export const crewFigures = (rows: CrewRow[]): CrewRow[] =>
  rows
    .filter((row) => row.position !== "waiting crew")
    .map((row, index) => ({ row, index }))
    .sort(
      (a, b) =>
        figureRank(a.row) - figureRank(b.row) || (b.row.seconds ?? 0) - (a.row.seconds ?? 0) || a.index - b.index,
    )
    .map(({ row }) => row);
