import { clockDateTime, clockTime } from "../clock";
import { GATE_RED_SECONDS, RUN_RED_SECONDS } from "../crew";
import { AI_LOW_USD, aiPlanFindings, githubLimitFindings, portsFinding, sshFinding } from "../findings";
import { ackKey, money } from "../format";
import { webUrl } from "../links";
import {
  composeRowText,
  type PriorityAction,
  type PrioritySourceRow,
  priorityRow,
  type RowParts,
  type RowTip,
  rowIdentity,
} from "../priority";
import { providerLimit } from "../provider-limit";
import { cleanError, NO_REASON, reasonOr, spokenName } from "../reasons";
import { setupHref } from "../setup";
import { isRead, type Job, type MachineRecord } from "../snapshot";
import { usageOut } from "../toasts";
import type { AiRow } from "./ai";
import { unknownProviders } from "./ai";
import { commentKindsError } from "./comment-kinds";
import { badConfigValues, type Config, isDay, repoNames, unknownConfigKeys } from "./config";
import type { DeathRecord } from "./deaths";
import type { Domain } from "./domains";
import { GATEWAY_SETTLE_S, GATEWAY_START_S, TICKER_STALE_S } from "./hermes";
import { labelFailureRows } from "./label-failures";
import type { GithubLimit } from "./machines";
import type { Checked } from "./services";
import type { VendorRow } from "./vendors";
import type { XUsage } from "./x";

export type Warning = PrioritySourceRow;

const findingRow = (fields: Warning): Warning => ({ ...fields, parts: { fact: fields.text } });

const cardWarning = (
  kind: string,
  machine: string,
  ref: { repo: string; number: number; lane?: string | null },
  fact: string,
) => {
  const cardRef = { repo: ref.repo, number: ref.number, ...(ref.lane ? { lane: ref.lane } : {}) };
  const subject = { repo: cardRef.repo, number: cardRef.number };
  const parts: RowParts = { subject, fact, factAfter: true, cardRef, kind, machine };
  return { text: composeRowText(parts), parts, cardRef };
};

const JOB_LATE_S = 10 * 60;
const PORTS_SHOWN = 10;

const providerName = (p: string) => ({ nous: "Nous", anthropic: "Anthropic" })[p] ?? p;

const START_TAILSCALE: PriorityAction = { kind: "post", label: "Start Tailscale", post: "/api/tailscale" };
const START_HERMES: PriorityAction = { kind: "post", label: "Start Hermes", post: "/api/hermes" };

const secs = (t: unknown): number | undefined => {
  const n = typeof t === "string" ? Date.parse(t) : Number.NaN;
  return Number.isNaN(n) ? undefined : n / 1000;
};
const oldest = (ts: unknown[]): number | undefined => {
  const n = ts.map(secs).filter((x): x is number => x !== undefined);
  return n.length ? Math.min(...n) : undefined;
};
const ageText = (s: number) => (s < 3600 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`);
const runAge = (s: number) =>
  s < 86400 ? ageText(s) : `${Math.floor(s / 86400)} ${Math.floor(s / 86400) === 1 ? "day" : "days"}`;

export const RENEWS_WARN_DAYS = 7;

export function renewalDays(renews: unknown, now = Date.now()): number | null {
  if (!isDay(renews)) return null;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((day(new Date(`${renews}T12:00:00`)) - day(new Date(now))) / 86_400_000);
}

export interface WarningInputs {
  machines: MachineRecord[];
  github: GithubLimit;
  cfg: Config;
  services: Checked[];
  domains: Domain[];
  ticketsError: string | null;
  vendors?: VendorRow[];
  x: XUsage | null;
  ai: AiRow[];
  jog?: { error?: string | null; unset?: boolean } | null;
  catalog?: ReadonlySet<string>;
  online?: boolean;
  now?: number;
  deaths?: DeathRecord[];
}

const STUCK_REVIEW_S = 3600;
export const LEFTOVER_GRACE_S = 600;

const GITHUB = "GitHub";
const NO_RUN_LOG = /failed to get run log|log not found/i;
const MARKER_CARD = / card #\d+\s*$/;
const PREFLIGHT = /^preflight:/;

function githubActionsDown(w: WarningInputs): boolean {
  const watched = (w.cfg.vendors || []).some((v) => v.name === GITHUB && v.attention);
  const gh = (w.vendors || []).find((v) => v.name === GITHUB);
  return watched && !!gh?.incidents.some((i) => !i.stale && (i.where || []).some((p) => /actions/i.test(p)));
}

const hermesBack = (ai: AiRow[]) => ai.some((a) => a.provider === "nous" && a.left != null && !a.out);

function waitText(waiting: Map<string, string[]>): string {
  return [...waiting.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([repo, hosts]) => `. ${repo} builds wait on it (${hosts.join(", ")})`)
    .join("");
}

export function brokenStep(line?: string): { step: string; sha: string } {
  const rest = (line || "").replace(MARKER_CARD, "");
  const m = rest.match(/^(.*?):\s*base\s+([0-9a-f]{7,40})/);
  return m ? { step: m[1], sha: m[2].slice(0, 7) } : { step: rest, sha: "" };
}

const CI_STEP = /^Jog CI (\S+)$/;

export interface BrokenMain {
  repo: string;
  line?: string;
  error?: string;
  failed?: string[];
  summary?: string;
}

export function whatFails(b: BrokenMain): string {
  const { step } = brokenStep(b.line);
  const n = b.failed?.length ?? 0;
  if (CI_STEP.test(step) || /\b(test|tests|pytest|vitest|bin\/ci|ci)\b/.test(step))
    return n ? `${n} ${n === 1 ? "test fails" : "tests fail"} on main` : "main's tests fail";
  if (/\bbuild\b/.test(step)) return "main's build fails";
  if (/\blint\b/.test(step)) return "main's lint fails";
  if (/\btypecheck\b/.test(step)) return "main's typecheck fails";
  return "main's checks fail";
}

const PREFLIGHT_MISSING = /^preflight:\s*missing\s+/;

function missingOf(b: BrokenMain): string | null {
  const { step } = brokenStep(b.line);
  return PREFLIGHT_MISSING.test(step) ? step.replace(PREFLIGHT_MISSING, "").split(/;\s*/).join(" and ") : null;
}

export function hostBrokenText(b: BrokenMain, host: string) {
  const missing = missingOf(b);
  return `${host} can't build ${b.repo} cards: ${missing ? `it is missing ${missing}` : whatFails(b)}`;
}

export function hostBrokenTip(b: BrokenMain, host: string): RowTip {
  const missing = missingOf(b);
  if (missing)
    return {
      title: `${host} is missing what ${b.repo} needs`,
      text: `Before ${host} builds a ${b.repo} card, it checks that its tools and keys are there. Until they are, ${host} builds no ${b.repo} cards.`,
      facts: [["Missing", missing]],
    };
  const { step, sha } = brokenStep(b.line);
  const ci = step.match(CI_STEP);
  const tests = /tests? fails?/.test(whatFails(b)) ? "main's tests fail" : whatFails(b);
  const facts: [string, string][] = [
    ...(ci ? [["Suite", `the unit tests in GitHub Actions (${ci[1]})`] as [string, string]] : []),
    ...(b.summary ? [["Result", b.summary] as [string, string]] : []),
    ...(b.failed || []).slice(0, 8).map((t) => ["Failed", t] as [string, string]),
    ...((b.failed?.length ?? 0) > 8 ? [["Failed", `and ${(b.failed?.length ?? 0) - 8} more`] as [string, string]] : []),
    ...(sha ? [["Commit", sha] as [string, string]] : []),
    ...(b.error && !b.failed?.length ? [["Error", cleanError(b.error)] as [string, string]] : []),
  ];
  return {
    title: `${host} can't build ${b.repo} cards: ${tests}`,
    text: `Before ${host} builds a card, it runs main's checks. They fail, so ${host} builds no ${b.repo} cards until they pass again.`,
    facts,
  };
}

function ciRunsUrl(cfg: Config, repo: string, line?: string): string | undefined {
  const ci = brokenStep(line).step.match(CI_STEP);
  const full = repo.includes("/") ? repo : repoNames(cfg, repo)[0];
  if (!ci || !full) return undefined;
  return `https://github.com/${full}/actions/workflows/${ci[1]}?query=branch%3Amain`;
}

const EXIT_CODE = /^script exited with code \d+$/i;
const NAMES_A_FAILURE =
  /(?<!\b0 )\b(?:fail(?:ed|ure|s)?|error|fatal|cannot|could not|couldn't|stopped|refused|missing|nothing|not found|no such)\b/i;
const TOTALS_LINE = /\b\d+ runs?, \d+ failed\b/i;
const STEP_FAILED = /:\s*FAILED:\s*(.+)$/i;
const STEP_TIME = /(?:,\s*|\s+)\d+(?:\.\d+)?\s*(?:s|secs?|seconds?|m|mins?|minutes?)\s*$/i;
const STOP_LINE = /^stopped: \S/i;
const STOP_LINE_CHARS = 240;
const STOP_WORD = /^stopped:\s*/i;
const TIP_CHARS = 400;
const SAID_LINES = 3;
const SAID_LINE_CHARS = 120;

function jobLines(j: Job): string[] {
  return String(j.last_output || "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line && !TOTALS_LINE.test(line))
    .map((line) => (line.length > SAID_LINE_CHARS ? `${line.slice(0, SAID_LINE_CHARS - 1)}…` : line))
    .map((line) => line.replace(/\.$/, ""));
}

function stepReason(line: string): string | null {
  const failed = line.match(STEP_FAILED);
  if (!failed) return null;
  return failed[1].replace(STEP_TIME, "").trim().replace(/\.$/, "");
}

function jobSaid(j: Job): string {
  const lines = jobLines(j);
  const steps = lines.map(stepReason).filter((reason): reason is string => !!reason);
  const named = steps.length ? steps : lines.filter((line) => NAMES_A_FAILURE.test(line));
  const picked = named.length ? named : lines;
  const once = picked.filter((line, at) => picked.lastIndexOf(line) === at);
  return once.slice(-SAID_LINES).join("; ");
}

function jobStopped(j: Job): string {
  const stops = String(j.last_output || "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => STOP_LINE.test(line));
  const stop = (stops.at(-1) ?? "").slice(0, STOP_LINE_CHARS);
  if (!stop) return "";
  return `${stop[0].toUpperCase()}${stop.slice(1)}${/[.!?]$/.test(stop) ? "" : "."}`;
}

function jobError(j: Job): string {
  const stopped = jobStopped(j).replace(STOP_WORD, "");
  if (stopped) return stopped;
  const error = String(j.last_error || "").trim();
  if (error && !EXIT_CODE.test(error)) return error;
  return jobSaid(j);
}

export function failedJobText(j: Job, machine: string): string {
  const error = jobError(j);
  const named = jobLines(j).some((line) => stepReason(line) !== null || NAMES_A_FAILURE.test(line));
  const onlySaid = error === jobSaid(j) && !named;
  return `${spokenName(j.name)} failed on ${machine}: ${onlySaid ? NO_REASON : reasonOr(error)}`;
}

export function failedJobTip(j: Job, title: string): RowTip {
  const said = cleanError(jobError(j)).slice(0, TIP_CHARS);
  const about = typeof j.what === "string" && j.what !== j.script ? j.what.trim() : "";
  const when = (label: string, at: unknown): [string, string][] =>
    secs(at) ? [[label, clockDateTime(new Date((secs(at) as number) * 1000))]] : [];
  return {
    title,
    text: said || "Nothing in its output says why. The wrench opens a session that finds out.",
    facts: [
      ...(about ? [["What it does", about] as [string, string]] : []),
      ...when("Failed", j.last_run_at),
      ...when("Next run", j.next_run_at),
    ],
  };
}

export const DISK_WARN_PERCENT = 85;

function withError(row: Warning, error: string | null | undefined): Warning {
  const text = cleanError(error).slice(0, TIP_CHARS);
  return text ? { ...row, tip: { title: row.text, text, facts: [] } } : row;
}

export const NO_INTERNET = "No internet connection";

const sameLocalDay = (iso: string, now: number) => {
  const at = new Date(iso);
  const today = new Date(now);
  return (
    at.getFullYear() === today.getFullYear() && at.getMonth() === today.getMonth() && at.getDate() === today.getDate()
  );
};

const upText = (seconds: number) => {
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h`;
  return `${Math.floor(seconds / 86400)} d`;
};

export function deathWarning(deaths: DeathRecord[], now = Date.now()): Warning | null {
  const today = deaths.filter((d) => sameLocalDay(d.cameBackAt, now));
  if (!today.length) return null;
  const last = today[today.length - 1];
  const at = clockTime(last.cameBackAt, { hour: "2-digit", minute: "2-digit", hour12: false });
  const text = `Collector restarted ${today.length} ${today.length === 1 ? "time" : "times"} today, last at ${at}, ${last.cause}`;
  return {
    group: "cant-work",
    level: "warn",
    text,
    tip: {
      title: text,
      text: "Each record is a run that ended without an update or a stop. An unknown cause was not guessed.",
      facts: today.map((d) => [
        clockTime(d.cameBackAt, { hour: "2-digit", minute: "2-digit", hour12: false }),
        `${d.cause}, last alive ${clockTime(d.lastAliveAt, { hour: "2-digit", minute: "2-digit", hour12: false })}, up ${upText(d.uptimeSeconds)}, ${d.commit ? d.commit.slice(0, 7) : "no build"}`,
      ]),
    },
  };
}

export function warnings(w: WarningInputs): Warning[] {
  if (w.online === false) return [priorityRow({ group: "cant-work", level: "error", text: NO_INTERNET })];
  const out: Warning[] = [];
  const push = (...rows: Warning[]) => out.push(...rows.map((r) => priorityRow(r)));
  const death = deathWarning(w.deaths ?? [], w.now ?? Date.now());
  if (death) push(death);
  const byScript = new Map<string, string[]>();
  const unknown = unknownConfigKeys(w.cfg);
  if (unknown.length)
    push({
      group: "cant-work",
      level: "warn",
      text: `config.json has ${unknown.length === 1 ? "a key" : `${unknown.length} keys`} Collector does not read: ${unknown.join(", ")}`,
    });
  const bad = badConfigValues(w.cfg);
  if (bad.length)
    push({
      group: "cant-work",
      level: "warn",
      text: `config.json has ${bad.length === 1 ? "a value" : `${bad.length} values`} Collector does not use: ${bad.join("; ")}`,
    });
  const strangers = unknownProviders(w.machines, w.catalog ?? new Set());
  if (strangers.length)
    push({
      group: "cant-work",
      level: "warn",
      text: `Hermes profiles name ${strangers.length === 1 ? "a provider" : `${strangers.length} providers`} Collector does not know: ${strangers
        .map((u) => (u.machines.length ? `${u.provider} (${u.machines.join(", ")})` : u.provider))
        .join(", ")}. The AI usage panel draws no row for ${strangers.length === 1 ? "it" : "them"}.`,
    });
  const kinds = commentKindsError();
  if (kinds)
    push(
      withError(
        {
          group: "cant-work",
          level: "error",
          text: `Waiting cards show no Ask: Collector can't read comment_kinds.json (${reasonOr(kinds)})`,
        },
        kinds,
      ),
    );
  const what = w.cfg.jobs || {};
  const work = w.cfg.work_script || {};
  const workJobs = new Set(work.jobs || []);
  const workLabel = work.label || "The work script";
  const actionsDown = githubActionsDown(w);
  const waitingOnGithub = new Map<string, string[]>();
  const here = w.machines.find((m) => m.local);
  const hereTail = here && isRead(here) ? here.tailscale : null;
  const hereDown = !!hereTail && hereTail !== "Running";
  push(...labelFailureRows(w.machines, w.now ?? Date.now(), hermesBack(w.ai)));
  for (const m of w.machines) {
    if (!isRead(m)) continue;
    for (const b of m.host_broken || []) {
      if (!b?.repo) continue;
      if (NO_RUN_LOG.test(b.error || "")) {
        if (actionsDown) waitingOnGithub.set(b.repo, [...(waitingOnGithub.get(b.repo) || []), m.name]);
        continue;
      }
      if (MARKER_CARD.test(b.line || "") && !PREFLIGHT.test(b.line || "")) continue;
      const url = ciRunsUrl(w.cfg, b.repo, b.line);
      push({
        group: "cant-work",
        level: "error",
        text: hostBrokenText(b, m.name),
        tip: hostBrokenTip(b, m.name),
        ...(url ? { url } : {}),
        act: { kind: "debug", debug: { fixMain: { machine: m.name, repo: b.repo } } },
      });
    }
    for (const r of m.running || []) {
      if (r?.type !== "leftover" || !r.repo || typeof r.card !== "number") continue;
      if ((Number(r.seconds) || 0) < LEFTOVER_GRACE_S) continue;
      push({
        group: "cant-work",
        level: "error",
        ...cardWarning(
          "leftover",
          m.name,
          { repo: String(r.repo).split("/").pop() ?? "", number: Number(r.card) },
          `has a leftover process on ${m.name}: ${r.name || "one"}${r.port ? ` on port ${r.port}` : ""} has run for ${runAge(Number(r.seconds) || 0)} and no agent uses it`,
        ),
        act: { kind: "debug", debug: { leftover: { machine: m.name, repo: String(r.repo), card: Number(r.card) } } },
      });
    }
    for (const r of m.stuck_reviews || []) {
      const waited = (w.now ?? Date.now()) / 1000 - Number(r?.released_at);
      if (!r?.repo || !r?.number || !(waited >= STUCK_REVIEW_S)) continue;
      push({
        group: "cant-work",
        level: "warn",
        ...cardWarning(
          "stuck-review",
          m.name,
          { repo: String(r.repo).split("/").pop() ?? "", number: Number(r.number) },
          `has waited ${ageText(waited)} for a reviewer: the last one stopped on ${m.name}`,
        ),
      });
    }
    const tailnetDown = !!m.tailscale && m.tailscale !== "Running";
    if (
      tailnetDown &&
      !(m.jobs || []).some((j) => j.enabled && j.ssh_host && j.last_status && !j.last_status.startsWith("ok"))
    )
      push({
        group: "cant-work",
        level: "warn",
        text: `Tailscale is ${String(m.tailscale).toLowerCase()} on ${m.name}`,
        ...(m.local ? { act: START_TAILSCALE } : {}),
      });
    const disk = m.disk?.used_percent;
    if (typeof disk === "number" && disk > DISK_WARN_PERCENT)
      push({
        group: "cant-work",
        level: "warn",
        text: `${m.name} is running out of room: its disk is ${disk}% full`,
      });
    const gw = m.hermes_gateway;
    if (gw) {
      const age = typeof gw.ticker_age_s === "number" ? gw.ticker_age_s : null;
      const up = typeof gw.uptime_s === "number" ? gw.uptime_s : null;
      const stale = age !== null && age > (gw.ticker_stale_s ?? TICKER_STALE_S);
      if (!gw.running)
        push({
          group: "cant-work",
          level: "error",
          text: `Hermes gateway is down on ${m.name}`,
          ...(m.local ? { act: START_HERMES } : {}),
        });
      else if (stale && up !== null && up < GATEWAY_SETTLE_S)
        push({
          group: "cant-work",
          level: "warn",
          text: `Hermes routines are paused on ${m.name}: it restarted ${ageText(up)} ago, and they start in about ${Math.max(1, Math.round((GATEWAY_START_S - up) / 60))} min`,
        });
      else if (stale && age !== null)
        push({
          group: "cant-work",
          level: "warn",
          text: `Hermes routines stopped on ${m.name}: the scheduler last ran ${ageText(age)} ago`,
          ...(m.local ? { act: START_HERMES } : {}),
        });
    }
    for (const j of m.jobs || []) {
      j.machine = m.name;
      j.what = what[String(j.name)] ?? (j.script || "");
      if (!j.enabled) continue;
      const why = providerLimit(j.last_error);
      if (j.last_status && !j.last_status.startsWith("ok") && !j.fixed) {
        const act: PriorityAction | undefined =
          j.ssh_host && tailnetDown && m.local
            ? START_TAILSCALE
            : !why && j.id
              ? { kind: "debug", debug: { machine: m.name, id: String(j.id) } }
              : undefined;
        const text = why ? `${spokenName(j.name)} stopped on ${m.name}: ${why}` : failedJobText(j, m.name);
        push(
          priorityRow(
            {
              group: "jobs",
              level: why ? "warn" : "error",
              text,
              tip: failedJobTip(j, text),
              ...(act ? { act } : {}),
              ...(secs(j.last_run_at) ? { since: secs(j.last_run_at) } : {}),
            },
            why ? { ...rowIdentity(ackKey(j)), next: j.next_run_at ?? null } : undefined,
          ),
        );
      }
      const due = secs(j.next_run_at);
      const late = due ? Date.now() / 1000 - due : 0;
      if (due && late >= JOB_LATE_S && j.state !== "running")
        push({
          group: "jobs",
          level: "error",
          text: `${spokenName(j.name)} didn't start on ${m.name}: it was due ${ageText(late)} ago`,
          ...(j.id ? { act: { kind: "debug", debug: { machine: m.name, id: String(j.id) } } } : {}),
          since: due,
        });
      const key = j.scheduler === "docker" ? null : j.name !== null && workJobs.has(j.name) ? workLabel : j.script;
      if (key) {
        const k = JSON.stringify([key, m.name]);
        byScript.set(k, [...(byScript.get(k) || []), j.name ?? ""]);
      }
    }
    for (const x of m.watch || [])
      if (x.state !== "busy" && x.state !== "ok") {
        const failed = x.state === "failed";
        const why = failed ? reasonOr(x.detail) : x.detail || "";
        const said =
          x.state === "unknown"
            ? `Collector can't watch ${x.name === "watch" ? "anything" : x.name} on ${m.name}`
            : `${x.name} ${failed ? "failed" : `is ${x.state}`} on ${m.name}`;
        const text = why ? `${said}: ${why}` : said;
        push({
          group: "jobs",
          level: failed ? "error" : "warn",
          text,
          ...(failed && x.detail ? { tip: { title: text, text: cleanError(x.detail), facts: [] } } : {}),
        });
      }
    for (const g of m.crew?.gates || []) {
      if (!g || typeof g.repo !== "string" || !Number.isInteger(g.card)) continue;
      const seconds = typeof g.seconds === "number" ? g.seconds : 0;
      if (seconds < GATE_RED_SECONDS) continue;
      const queued = g.waitingForGate === true;
      push({
        group: "jobs",
        level: "error",
        ...cardWarning(
          "gate",
          m.name,
          { repo: g.repo, number: g.card },
          queued
            ? `has waited over ${GATE_RED_SECONDS / 60} min for its final checks on ${m.name}: another card's checks are running`
            : `has been in its final checks on ${m.name} for over ${GATE_RED_SECONDS / 60} min`,
        ),
        since: Date.now() / 1000 - seconds,
      });
    }
    const now = Date.now() / 1000;
    const waiting = m.crew?.waiting;
    const waitingSince = waiting?.stepSince ?? waiting?.since;
    const runs = [
      ...(m.crew?.slots || []).map((s) => ({
        repo: s.state === "held" ? s.repo : undefined,
        card: s.card,
        seconds: s.seconds ?? 0,
        doing: s.role === "review" ? "a reviewer" : "a builder",
      })),
      {
        repo: waiting?.repo,
        card: waiting?.card,
        seconds: waitingSince === undefined ? 0 : now - waitingSince,
        doing: "the waiting crew",
      },
    ];
    for (const r of runs) {
      if (!r.repo || r.card === undefined || r.seconds < RUN_RED_SECONDS) continue;
      push({
        group: "jobs",
        level: "error",
        ...cardWarning(
          "crew-run",
          m.name,
          { repo: r.repo, number: r.card },
          `has been with ${r.doing} on ${m.name} for over ${RUN_RED_SECONDS / 3600} h`,
        ),
        since: now - r.seconds,
      });
    }
    for (const n of m.notices || []) {
      const href = webUrl(n?.href);
      if (n?.text && n.login?.machine && n.login?.provider) {
        push({
          group: "cant-work",
          level: "error",
          text: String(n.text),
          act: {
            kind: "login",
            login: {
              machine: String(n.login.machine),
              provider: String(n.login.provider),
              label: `Sign in to ${providerName(String(n.login.provider))} on ${n.login.machine}`,
            },
          },
        });
        continue;
      }
      if (n?.text)
        push(
          priorityRow(
            {
              group: "good-news",
              level: n.level === "error" ? "error" : "warn",
              text: String(n.text),
              ...(href ? { url: href } : {}),
              ...(n.fix ? { fix: n.fix } : {}),
            },
            rowIdentity(String(n.key || n.text)),
          ),
        );
    }
    const open = portsFinding(m.name, m.network);
    if (open) {
      const shown = open.ports.slice(0, PORTS_SHOWN);
      const rest = open.count - shown.length;
      push(
        findingRow({
          group: "security",
          level: "error",
          text: `${open.count === 1 ? "1 port" : `${open.count} ports`} on ${m.name} ${open.count === 1 ? "is" : "are"} open to anyone on the internet: ${shown.join(", ")}${rest ? `, and ${rest} more (see the Network page)` : ""}`,
        }),
      );
    }
    const ssh = sshFinding(m.name, m.network);
    if (ssh?.flags.includes("passwordauthentication"))
      push(findingRow({ group: "security", level: "error", text: `SSH on ${m.name}: password authentication is on` }));
    if (ssh?.flags.includes("permitrootlogin"))
      push(findingRow({ group: "security", level: "error", text: `SSH on ${m.name}: root login is on` }));
  }
  for (const [k, where] of byScript) {
    const [script, machine] = JSON.parse(k);
    if (where.length > 1)
      push({
        group: "cant-work",
        level: "warn",
        text: `${where.length} routines on ${machine} start the same script: ${where.map(spokenName).join(", ")}`,
        tip: {
          title: "The same work may run twice",
          text: "If they do the same thing, keep one and turn the others off.",
          facts: [["Script", String(script).split("/").pop() ?? ""]],
        },
      });
  }
  for (const s of Array.isArray(w.cfg.subscriptions) ? w.cfg.subscriptions : []) {
    const days = renewalDays(s.renews);
    if ((s.status || "active") === "active" && days != null && days >= 0 && days <= RENEWS_WARN_DAYS)
      push({
        group: "money",
        level: "warn",
        text: `${s.name} renews on ${s.renews} for ${money(s.amount, s.currency || "USD")}`,
      });
  }
  for (const d of w.domains) {
    if (d.registered && d.days != null && d.days <= 30)
      push(
        priorityRow(
          {
            group: "cant-work",
            level: d.days <= 7 ? "error" : "warn",
            text: `${d.name} expires in ${d.days} days (${d.expires}) at ${d.registrar || "its registrar"}`,
          },
          rowIdentity("domain", d.name, String(d.expires)),
        ),
      );
    if (d.auto_renew === false && d.days != null && d.days <= 60)
      push({
        group: "cant-work",
        level: "warn",
        text: `${d.name} expires in ${d.days} days and auto-renew is off`,
      });
    if (d.ssl_days != null && d.ssl_days <= 14)
      push({
        group: "cant-work",
        level: "error",
        text: `The HTTPS certificate of ${d.name} runs out in ${d.ssl_days} days`,
      });
  }
  const GITHUB_LIMIT_NAMES = { graphql: "GraphQL", core: "REST" } as const;
  for (const found of githubLimitFindings(w.github)) {
    if (!found.low) continue;
    push(
      findingRow({
        group: "money",
        level: "error",
        text: `GitHub ${GITHUB_LIMIT_NAMES[found.name]} limit nearly gone: ${found.left} of ${found.limit} left`,
      }),
    );
  }
  const ga = w.github.actions;
  const overActions = Boolean(ga?.used != null && ga.limit && ga.used >= ga.limit);
  if (ga?.used != null && ga.limit && (overActions ? (ga.billed ?? 0) > 0 : ga.used >= ga.limit * 0.9))
    push({
      group: "money",
      level: ga.used >= ga.limit ? "error" : "warn",
      text: `GitHub Actions: ${ga.used.toLocaleString()} of ${ga.limit.toLocaleString()} included minutes used this month${ga.used >= ga.limit ? " (each extra minute is billed)" : ""}`,
      url: "https://github.com/settings/billing",
      aside: `$${(ga.billed ?? 0).toFixed(2)} billed`,
    });
  for (const x of w.services)
    if (x.status === "down")
      push(
        withError(
          { group: "cant-work", level: "error", text: `${x.name} is down: ${reasonOr(x.error)}`, url: x.url },
          x.error,
        ),
      );
  for (const m of w.machines)
    if (m.error)
      push(
        withError(
          {
            group: "cant-work",
            level: "error",
            text: `${m.name} can't be reached: ${!m.local && hereDown ? `Tailscale is ${String(hereTail).toLowerCase()} on ${here?.name}` : reasonOr(m.error)}`,
            ...(!m.local && hereDown ? { act: START_TAILSCALE } : {}),
          },
          m.error,
        ),
      );
  if (w.ticketsError)
    push(
      withError(
        priorityRow(
          {
            group: "cant-work",
            level: "warn",
            text: `Collector can't read the cards: ${reasonOr(w.ticketsError)}`,
          },
          rowIdentity("tickets", w.ticketsError),
        ),
        w.ticketsError,
      ),
    );
  const watched = new Set((w.cfg.vendors || []).filter((v) => v.attention).map((v) => v.name));
  for (const v of w.vendors || [])
    if (watched.has(v.name) && v.incidents.length)
      push(
        priorityRow(
          {
            group: "cant-work",
            level: v.state === "major" || v.state === "critical" ? "error" : "warn",
            text: `${v.name} incident: ${v.incidents.map((i) => `${i.name.replace(/\.\s*$/, "")} (${i.impact})`).join("; ")}${
              v.name === GITHUB ? waitText(waitingOnGithub) : ""
            }`,
            url: v.url,
            ...(oldest(v.incidents.map((i) => i.opened)) ? { since: oldest(v.incidents.map((i) => i.opened)) } : {}),
          },
          rowIdentity(
            "vendor",
            v.name,
            v.incidents.map((i) => i.name).join("|"),
            ...(v.name === GITHUB && waitingOnGithub.size
              ? [`waits:${[...waitingOnGithub.keys()].sort().join(",")}`]
              : []),
          ),
        ),
      );
  const xc = w.x?.credits?.total;
  if (typeof xc === "number" && xc < AI_LOW_USD)
    push({
      group: "money",
      level: "error",
      text: `Every routine that reads X ${xc < 0.005 ? "has stopped: the X API credits ran out" : `will stop soon: $${xc.toFixed(2)} of X API credits left`}`,
      url: "https://console.x.com",
    });
  const plans = aiPlanFindings(w.ai);
  const metered = plans.filter((f) => f.left != null || f.windows.length);
  if (metered.length && metered.every((f) => f.out))
    push(
      findingRow({
        group: "limits",
        level: "error",
        text: `Every AI plan is out: ${metered.map((f) => f.provider).join(", ")}. The lanes stop until one resets.`,
      }),
    );
  else
    for (const f of plans) {
      const spent = usageOut(f);
      if (spent) push(findingRow({ group: "limits", level: "error", text: spent, ...(f.link ? { url: f.link } : {}) }));
    }
  if (w.jog?.error)
    push(
      withError(
        { group: "jobs", level: "error", text: `Collector can't read the Jog minutes: ${reasonOr(w.jog.error)}` },
        w.jog.error,
      ),
    );
  for (const a of w.ai) {
    const note = a.note ?? "";
    if (a.kind === "usage" && /No .*_API_KEY|ENOENT|missing|not installed/i.test(note))
      push(
        withError(
          {
            group: "jobs",
            level: "warn",
            text: `Collector can't read the ${providerName(a.provider)} usage: ${reasonOr(note)}`,
            act: { kind: "go", href: setupHref("ai"), label: "Open AI settings" },
          },
          note,
        ),
      );
  }
  return out;
}
