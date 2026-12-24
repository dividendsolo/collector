import { GATE_RED_SECONDS, RUN_RED_SECONDS } from "../crew";
import { ackKey, money } from "../format";
import { webUrl } from "../links";
import { type PriorityAction, type PrioritySourceRow, priorityOrder, type RowTip } from "../priority";
import { providerLimit, providerLimitText } from "../provider-limit";
import { setupHref } from "../setup";
import { isRead, type Job, type MachineRecord } from "../snapshot";
import { usageOut } from "../toasts";
import type { AiRow } from "./ai";
import { AI_LOW_USD, unknownProviders } from "./ai";
import { commentKindsError } from "./comment-kinds";
import { badConfigValues, type Config, isDay, repoNames, unknownConfigKeys } from "./config";
import type { Domain } from "./domains";
import { GATEWAY_SETTLE_S, GATEWAY_START_S, TICKER_STALE_S } from "./hermes";
import { labelFailureRows } from "./label-failures";
import type { GithubLimit } from "./machines";
import { exposedSockets } from "./network";
import type { Checked } from "./services";
import type { VendorRow } from "./vendors";
import type { XUsage } from "./x";

export type Warning = PrioritySourceRow;

const JOB_LATE_S = 10 * 60;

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

const RUNNER = /^uvx(?:\s+--with\s+\S+)*\s+/;

function suiteOf(step: string): string {
  return step.replace(RUNNER, "");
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
  if (missing) return `${b.repo}: ${host} is missing ${missing}, so it can't build ${b.repo} cards`;
  return `${b.repo}: ${whatFails(b)} on ${host}, so ${host} can't build ${b.repo} cards`;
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
  const what = ci ? `the unit tests in GitHub Actions (${ci[1]})` : step ? `\`${suiteOf(step)}\`` : "a check";
  const tests = /tests? fails?/.test(whatFails(b)) ? "main's tests fail" : whatFails(b);
  const facts: [string, string][] = [
    ["Suite", what],
    ...(b.summary ? [["Result", b.summary] as [string, string]] : []),
    ...(b.failed || []).slice(0, 8).map((t) => ["Failed", t] as [string, string]),
    ...((b.failed?.length ?? 0) > 8 ? [["Failed", `and ${(b.failed?.length ?? 0) - 8} more`] as [string, string]] : []),
    ...(sha ? [["Commit", sha] as [string, string]] : []),
    ...(b.error && !b.failed?.length ? [["Error", b.error] as [string, string]] : []),
  ];
  return {
    title: `${b.repo}: ${tests} on ${host}`,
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
  /\b(?:fail(?:ed|ure|s)?|error|fatal|cannot|could not|couldn't|stopped|refused|missing|nothing|not found|no such)\b/i;
const STOP_LINE = /^stopped: \S/i;
const STOP_LINE_CHARS = 240;
const SAID_LINES = 3;
const SAID_LINE_CHARS = 120;

function jobWhat(j: Job): string {
  const what = typeof j.what === "string" ? j.what.trim().replace(/\.$/, "") : "";
  return what && what !== j.script ? what : String(j.name || "a job");
}

function jobSaid(j: Job): string {
  const lines = String(j.last_output || "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((line) => (line.length > SAID_LINE_CHARS ? `${line.slice(0, SAID_LINE_CHARS - 1)}…` : line))
    .map((line) => line.replace(/\.$/, ""));
  const named = lines.filter((line) => NAMES_A_FAILURE.test(line));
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

export function failedJobText(j: Job, machine: string): string {
  const head = `${jobWhat(j)} on ${machine}: last run ${j.last_status}`;
  const stopped = jobStopped(j);
  if (stopped) return `${head}. ${stopped}`;
  const said = jobSaid(j);
  if (said) return `${head}. Its last output: ${said}.`;
  const error = String(j.last_error || "").trim();
  if (error && !EXIT_CODE.test(error)) return `${head} (${error.slice(0, 140)})`;
  const log = j.log_path || j.script_path;
  return log ? `${head}. Nothing in its output says why; read ${log}.` : head;
}

export const JOB_FAILS_TO_RAISE = 2;
export const DISK_WARN_PERCENT = 85;

function oneOff(j: Pick<Job, "failure_streak">): boolean {
  return typeof j.failure_streak === "number" && j.failure_streak < JOB_FAILS_TO_RAISE;
}

export const NO_INTERNET = "No internet connection";

export function warnings(w: WarningInputs): Warning[] {
  if (w.online === false) return [{ group: "cant-work", level: "error", text: NO_INTERNET }];
  const out: Warning[] = [];
  const byScript = new Map<string, string[]>();
  const unknown = unknownConfigKeys(w.cfg);
  if (unknown.length)
    out.push({
      group: "cant-work",
      level: "warn",
      text: `config.json has ${unknown.length === 1 ? "a key" : `${unknown.length} keys`} Collector does not read: ${unknown.join(", ")}`,
    });
  const bad = badConfigValues(w.cfg);
  if (bad.length)
    out.push({
      group: "cant-work",
      level: "warn",
      text: `config.json has ${bad.length === 1 ? "a value" : `${bad.length} values`} Collector does not use: ${bad.join("; ")}`,
    });
  const strangers = unknownProviders(w.machines, w.catalog ?? new Set());
  if (strangers.length)
    out.push({
      group: "cant-work",
      level: "warn",
      text: `Hermes profiles name ${strangers.length === 1 ? "a provider" : `${strangers.length} providers`} Collector does not know: ${strangers
        .map((u) => (u.machines.length ? `${u.provider} (${u.machines.join(", ")})` : u.provider))
        .join(", ")}. The AI usage panel draws no row for ${strangers.length === 1 ? "it" : "them"}.`,
    });
  const kinds = commentKindsError();
  if (kinds)
    out.push({
      group: "cant-work",
      level: "error",
      text: `Collector cannot read the Ask format from comment_kinds.json: ${kinds}. Waiting cards show no Ask until it is fixed.`,
    });
  const what = w.cfg.jobs || {};
  const work = w.cfg.work_script || {};
  const workJobs = new Set(work.jobs || []);
  const workLabel = work.label || "The work script";
  const actionsDown = githubActionsDown(w);
  const waitingOnGithub = new Map<string, string[]>();
  const here = w.machines.find((m) => m.local);
  const hereTail = here && isRead(here) ? here.tailscale : null;
  const hereDown = !!hereTail && hereTail !== "Running";
  out.push(...labelFailureRows(w.machines));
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
      out.push({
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
      out.push({
        group: "cant-work",
        level: "error",
        text: `left behind on ${m.name}: ${r.name || "a process"}${r.port ? ` on port ${r.port}` : ""} has run for ${runAge(Number(r.seconds) || 0)} in this card's worktree with nothing working for it.`,
        cardRef: { repo: String(r.repo).split("/").pop() ?? "", number: Number(r.card) },
        act: { kind: "debug", debug: { leftover: { machine: m.name, repo: String(r.repo), card: Number(r.card) } } },
      });
    }
    for (const r of m.stuck_reviews || []) {
      const waited = (w.now ?? Date.now()) / 1000 - Number(r?.released_at);
      if (!r?.repo || !r?.number || !(waited >= STUCK_REVIEW_S)) continue;
      out.push({
        group: "cant-work",
        level: "warn",
        text: `has waited in code-review for ${ageText(waited)} since the foreman released its stale review claim on ${m.name}. No reviewer has taken it.`,
        cardRef: { repo: String(r.repo).split("/").pop() ?? "", number: Number(r.number) },
      });
    }
    const tailnetDown = !!m.tailscale && m.tailscale !== "Running";
    if (
      tailnetDown &&
      !(m.jobs || []).some((j) => j.enabled && j.ssh_host && j.last_status && !j.last_status.startsWith("ok"))
    )
      out.push({
        group: "cant-work",
        level: "warn",
        text: `Tailscale is ${String(m.tailscale).toLowerCase()} on ${m.name}`,
        ...(m.local ? { act: START_TAILSCALE } : {}),
      });
    const disk = m.disk?.used_percent;
    if (typeof disk === "number" && disk > DISK_WARN_PERCENT)
      out.push({
        group: "cant-work",
        level: "warn",
        text: `${m.name} root disk is ${disk}% full`,
      });
    const gw = m.hermes_gateway;
    if (gw) {
      const age = typeof gw.ticker_age_s === "number" ? gw.ticker_age_s : null;
      const up = typeof gw.uptime_s === "number" ? gw.uptime_s : null;
      const stale = age !== null && age > (gw.ticker_stale_s ?? TICKER_STALE_S);
      if (!gw.running)
        out.push({
          group: "cant-work",
          level: "error",
          text: `Hermes gateway is down on ${m.name}`,
          ...(m.local ? { act: START_HERMES } : {}),
        });
      else if (stale && up !== null && up < GATEWAY_SETTLE_S)
        out.push({
          group: "cant-work",
          level: "warn",
          text: `Hermes restarted ${ageText(up)} ago on ${m.name}; cron starts in about ${Math.max(1, Math.round((GATEWAY_START_S - up) / 60))} min`,
        });
      else if (stale && age !== null)
        out.push({
          group: "cant-work",
          level: "warn",
          text: `Hermes cron ticker stopped ${ageText(age)} ago on ${m.name}`,
          ...(m.local ? { act: START_HERMES } : {}),
        });
    }
    for (const j of m.jobs || []) {
      j.machine = m.name;
      j.what = what[String(j.name)] ?? (j.script || "");
      if (!j.enabled) continue;
      const why = providerLimit(j.last_error);
      if (j.last_status && !j.last_status.startsWith("ok") && (why || !oneOff(j))) {
        const act: PriorityAction | undefined =
          j.ssh_host && tailnetDown && m.local
            ? START_TAILSCALE
            : !why && j.id
              ? { kind: "debug", debug: { machine: m.name, id: String(j.id) } }
              : undefined;
        out.push({
          group: "jobs",
          level: why ? "warn" : "error",
          text: why ? providerLimitText(j, m.name, why, String(j.last_error)) : failedJobText(j, m.name),
          ...(act ? { act } : {}),
          ...(why ? { ack: { key: ackKey(j), next: j.next_run_at ?? null } } : {}),
          ...(secs(j.last_run_at) ? { since: secs(j.last_run_at) } : {}),
        });
      }
      const due = secs(j.next_run_at);
      const late = due ? Date.now() / 1000 - due : 0;
      if (due && late >= JOB_LATE_S && j.state !== "running")
        out.push({
          group: "jobs",
          level: "error",
          text: `${j.name} on ${m.name} is ${Math.floor(late / 60)} min overdue`,
          ...(j.id ? { debug: { machine: m.name, id: String(j.id) } } : {}),
          since: due,
        });
      const key = j.scheduler === "docker" ? null : j.name !== null && workJobs.has(j.name) ? workLabel : j.script;
      if (key) {
        const k = JSON.stringify([key, m.name]);
        byScript.set(k, [...(byScript.get(k) || []), j.name ?? ""]);
      }
    }
    for (const x of m.watch || [])
      if (x.state !== "busy" && x.state !== "ok")
        out.push({
          group: "jobs",
          level: x.state === "failed" ? "error" : "warn",
          text: `${x.name} on ${m.name}: ${x.detail || x.state}`,
        });
    for (const g of m.crew?.gates || []) {
      if (!g || typeof g.repo !== "string" || !Number.isInteger(g.card)) continue;
      const seconds = typeof g.seconds === "number" ? g.seconds : 0;
      if (seconds < GATE_RED_SECONDS) continue;
      const queued = g.waitingForGate === true;
      out.push({
        group: "jobs",
        level: "error",
        text: queued ? `waiting on gate | ${m.name}` : `running gate | ${m.name}`,
        cardRef: { repo: g.repo, number: g.card },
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
        doing: s.role === "review" ? "still reviewing" : "still building",
      })),
      {
        repo: waiting?.repo,
        card: waiting?.card,
        seconds: waitingSince === undefined ? 0 : now - waitingSince,
        doing: "waiting crew still checking",
      },
    ];
    for (const r of runs) {
      if (!r.repo || r.card === undefined || r.seconds < RUN_RED_SECONDS) continue;
      out.push({
        group: "jobs",
        level: "error",
        text: `${r.doing} | ${m.name}`,
        cardRef: { repo: r.repo, number: r.card },
        since: now - r.seconds,
      });
    }
    for (const n of m.notices || []) {
      const href = webUrl(n?.href);
      if (n?.text && n.login?.machine && n.login?.provider) {
        out.push({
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
        out.push({
          group: "good-news",
          level: n.level === "error" ? "error" : "warn",
          text: String(n.text),
          ...(href ? { url: href } : {}),
          ...(n.fix ? { fix: n.fix } : {}),
          ack: { key: String(n.key || n.text), next: null },
        });
    }
    const open = exposedSockets(m);
    if (open.length) {
      const shown = open.slice(0, 10).map((s) => `${s.proto} ${s.port}`);
      const rest = open.length - shown.length;
      out.push({
        group: "security",
        level: "error",
        text: `${open.length === 1 ? "1 port" : `${open.length} ports`} on ${m.name} ${open.length === 1 ? "is" : "are"} open to anyone on the internet: ${shown.join(", ")}${rest ? `, and ${rest} more (see the Network page)` : ""}`,
      });
    }
    const ssh = m.network?.ssh;
    if (ssh?.source === "sshd -T" && ssh.passwordauthentication)
      out.push({ group: "security", level: "error", text: `SSH on ${m.name}: password authentication is on` });
    if (ssh?.source === "sshd -T" && ssh.permitrootlogin)
      out.push({ group: "security", level: "error", text: `SSH on ${m.name}: root login is on` });
  }
  for (const [k, where] of byScript) {
    const [script, machine] = JSON.parse(k);
    if (where.length > 1)
      out.push({
        group: "cant-work",
        level: "warn",
        text: `The same script (${script}) starts from ${where.length} jobs on ${machine}: ${where.join(", ")}`,
      });
  }
  for (const s of Array.isArray(w.cfg.subscriptions) ? w.cfg.subscriptions : []) {
    const days = renewalDays(s.renews);
    if ((s.status || "active") === "active" && days != null && days >= 0 && days <= RENEWS_WARN_DAYS)
      out.push({
        group: "money",
        level: "warn",
        text: `${s.name} renews on ${s.renews} for ${money(s.amount, s.currency || "USD")}`,
      });
  }
  for (const d of w.domains) {
    if (d.registered && d.days != null && d.days <= 30)
      out.push({
        group: "cant-work",
        level: d.days <= 7 ? "error" : "warn",
        text: `${d.name} expires in ${d.days} days (${d.expires}) at ${d.registrar || "its registrar"}`,
        ack: { key: `domain|${d.name}|${d.expires}`, next: null },
      });
    if (d.auto_renew === false && d.days != null && d.days <= 60)
      out.push({
        group: "cant-work",
        level: "warn",
        text: `${d.name} expires in ${d.days} days and auto-renew is off`,
      });
    if (d.ssl_days != null && d.ssl_days <= 14)
      out.push({
        group: "cant-work",
        level: "error",
        text: `The HTTPS certificate of ${d.name} runs out in ${d.ssl_days} days`,
      });
  }
  for (const [k, name] of [
    ["graphql", "GraphQL"],
    ["core", "REST"],
  ] as const) {
    const g = w.github[k];
    if (g && g.limit - g.used < 500)
      out.push({
        group: "money",
        level: "error",
        text: `GitHub ${name} limit nearly gone: ${Math.max(0, g.limit - g.used)} of ${g.limit} left`,
      });
  }
  const ga = w.github.actions;
  if (ga?.used != null && ga.limit && ga.used >= ga.limit * 0.9)
    out.push({
      group: "money",
      level: ga.used >= ga.limit ? "error" : "warn",
      text: `GitHub Actions: ${ga.used.toLocaleString()} of ${ga.limit.toLocaleString()} included minutes used this month${ga.used >= ga.limit ? " (each extra minute is billed)" : ""}`,
      url: "https://github.com/settings/billing",
      aside: `$${(ga.billed ?? 0).toFixed(2)} billed`,
    });
  for (const x of w.services)
    if (x.status === "down")
      out.push({ group: "cant-work", level: "error", text: `${x.name} is down: ${x.error} (${x.url})` });
  for (const m of w.machines)
    if (m.error)
      out.push({
        group: "cant-work",
        level: "error",
        text: `Could not read ${m.name}: ${m.error}${!m.local && hereDown ? ` (Tailscale is ${String(hereTail).toLowerCase()} on ${here?.name})` : ""}`,
        ...(!m.local && hereDown ? { act: START_TAILSCALE } : {}),
      });
  if (w.ticketsError)
    out.push({
      group: "cant-work",
      level: "warn",
      text: `Could not list tickets: ${w.ticketsError}`,
      ack: { key: `tickets|${w.ticketsError}`, next: null },
    });
  const watched = new Set((w.cfg.vendors || []).filter((v) => v.attention).map((v) => v.name));
  for (const v of w.vendors || [])
    if (watched.has(v.name) && v.incidents.length)
      out.push({
        group: "cant-work",
        level: v.state === "major" || v.state === "critical" ? "error" : "warn",
        text: `${v.name} incident: ${v.incidents.map((i) => `${i.name.replace(/\.\s*$/, "")} (${i.impact})`).join("; ")}${
          v.name === GITHUB ? waitText(waitingOnGithub) : ""
        }`,
        url: v.url,
        ack: {
          key: `vendor|${v.name}|${v.incidents.map((i) => i.name).join("|")}${
            v.name === GITHUB && waitingOnGithub.size ? `|waits:${[...waitingOnGithub.keys()].sort().join(",")}` : ""
          }`,
          next: null,
        },
        ...(oldest(v.incidents.map((i) => i.opened)) ? { since: oldest(v.incidents.map((i) => i.opened)) } : {}),
      });
  const xc = w.x?.credits?.total;
  if (typeof xc === "number" && xc < AI_LOW_USD)
    out.push({
      group: "money",
      level: "error",
      text: `X API: $${xc.toFixed(2)} of credits left (top up before the X wire stops)`,
      url: "https://console.x.com",
    });
  const metered = w.ai.filter((a) => a.left != null || a.windows?.length);
  if (metered.length && metered.every((a) => a.out))
    out.push({
      group: "limits",
      level: "error",
      text: `Every AI plan is out: ${metered.map((a) => a.provider).join(", ")}. The lanes stop until one resets.`,
    });
  else
    for (const a of w.ai) {
      const spent = usageOut(a);
      if (spent) out.push({ group: "limits", level: "error", text: spent, ...(a.link ? { url: a.link } : {}) });
    }
  if (w.jog?.error)
    out.push({
      group: "jobs",
      level: "error",
      text: `Jog minutes cannot be read: ${w.jog.error}`,
    });
  for (const a of w.ai) {
    const note = a.note ?? "";
    if (a.kind === "usage" && /No .*_API_KEY|ENOENT|missing|not installed/i.test(note))
      out.push({
        group: "jobs",
        level: "warn",
        text: `${a.provider} usage cannot be read: ${note}`,
        act: { kind: "go", href: setupHref("ai"), label: "Open AI settings" },
      });
  }
  return priorityOrder(out);
}
