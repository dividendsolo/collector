import { homedir } from "node:os";
import { DEBUG_STEPS_ENV, type DebugStep } from "../debug-phases";
import { PHASE_OPTION, type Phase, phaseOf } from "../phase";
import { serverPort } from "../restart";
import { launchAgent, readAgentSetting } from "./agents";
import { config, type FixSkills, fixSkillsOf } from "./config";
import { debugSteps, debugStepsFile } from "./debug-steps";
import { FIX_SESSIONS } from "./fix-step";
import { hostSsh, onHostTmux, shellQuote } from "./host";
import { expandHome } from "./paths";
import { runText } from "./run";
import { jobTitle } from "./thread-title";

export interface DebugJob {
  id: string;
  name: string;
  last_status?: string | null;
  last_error?: string | null;
  last_run_at?: string | null;
  script_path?: string | null;
  profile?: string | null;
}

export interface DebugMachine {
  machine: string;
  ssh: string | null;
  local: boolean;
}

export const TRIAGE_KEY = "triage";

const CARD = /^[\w.-]+\/[\w.-]+$/;

function cardRef(card: { repo: string; number: number }): string {
  if (!CARD.test(card.repo) || !Number.isInteger(card.number) || card.number < 1)
    throw new Error(`not a card: ${card.repo}#${card.number}`);
  return `${card.repo}#${card.number}`;
}

export const triageKey = (card: { repo: string; number: number }) => `${TRIAGE_KEY}/${card.repo}#${card.number}`;

export const triagePrompt = (card: { repo: string; number: number }, skills: FixSkills = fixSkillsOf(config())) =>
  skills.triage ? `/skill:${skills.triage} ${cardRef(card)}` : `Triage ${cardRef(card)}`;

export const unblockKey = (card: { repo: string; number: number }) => `unblock/${card.repo}#${card.number}`;

export const unblockPrompt = (card: { repo: string; number: number }, skills: FixSkills = fixSkillsOf(config())) =>
  skills.waiting ? `/skill:${skills.waiting} ${cardRef(card)}` : `Unblock ${cardRef(card)}`;

export const mainKey = (fix: { machine: string; repo: string }) => `main/${fix.machine}/${fix.repo}`;

const onMachine = (m: DebugMachine) => (cmd: string) => (m.local || !m.ssh ? `\`${cmd}\`` : `\`ssh ${m.ssh} ${cmd}\``);

const skillPrefix = (skill?: string) => (skill ? `/skill:${skill} ` : "");

export function mainChecksPrompt(
  m: DebugMachine,
  b: { repo: string; step: string; sha: string; error?: string },
  foremanDir: string,
  skills: FixSkills = fixSkillsOf(config()),
): string {
  if (!/^[\w.-]+$/.test(b.repo)) throw new Error(`not a repo: ${b.repo}`);
  const on = onMachine(m);
  return [
    `${skillPrefix(skills.diagnosing)}${b.repo}'s main fails the foreman's checks on ${m.machine}, so the foreman there builds no ${b.repo} cards.`,
    `Failed step: ${b.step || "unknown"}${b.sha ? ` at ${b.sha}` : ""}.`,
    `Error: ${b.error || "none recorded"}.`,
    `Output: ${on(`cat ${foremanDir}/base-gate-${b.repo}.log`)}.`,
    `Marker: ${on(`cat ${foremanDir}/host-broken-${b.repo}`)}.`,
  ].join(" ");
}

export const leftoverKey = (l: { machine: string; repo: string; card: number }) =>
  `leftover/${l.machine}/${l.repo}#${l.card}`;

export function leftoverPrompt(
  m: DebugMachine,
  l: { repo: string; card: number; name?: string | null; port?: number; seconds?: number },
  skills: FixSkills = fixSkillsOf(config()),
): string {
  if (!/^[\w.-]+$/.test(l.repo)) throw new Error(`not a repo: ${l.repo}`);
  const on = onMachine(m);
  const tree = `~/code/${l.repo}/.worktrees/*-${l.card}`;
  return [
    `${skillPrefix(skills.diagnosing)}A process was left behind on ${m.machine} in ${l.repo}#${l.card}'s worktree with nothing working for it:`,
    `${l.name || "unknown"}${l.port ? ` on port ${l.port}` : ""}, running ${Math.round((l.seconds ?? 0) / 60)} min.`,
    `Find it: ${on(`pgrep -af '${l.repo}/.worktrees/[a-z]+-${l.card}'`)}, and its systemd scope with ${on(`systemctl --user list-units --type=scope`)}.`,
    `Stop it, then find why the foreman's stop_leftovers missed it, and say so on that card.`,
    `Worktree: ${tree}.`,
  ].join(" ");
}

const fixedCommand = (m: DebugMachine, j: DebugJob) =>
  `curl -sS http://localhost:${serverPort()}/api/job-fixed -H 'Content-Type: application/json' -d ${shellQuote(
    JSON.stringify({ machine: m.machine, id: j.id, run: j.last_run_at }),
  )}`;

export function debugPrompt(m: DebugMachine, j: DebugJob, skills: FixSkills = fixSkillsOf(config())): string {
  const on = onMachine(m);
  return [
    `${skillPrefix(skills.diagnosing)}The cron job "${j.name}" (Hermes job ${j.id}) failed on ${m.machine}.`,
    `Last run: ${j.last_run_at ?? "unknown"}, status ${j.last_status ?? "unknown"}.`,
    `Error: ${j.last_error || "none recorded"}.`,
    j.script_path ? `Script: ${j.script_path}.` : "No script: an agent job.",
    j.profile ? `Hermes profile: ${j.profile}.` : "",
    `Runs: ${on(`hermes cron runs ${j.id}`)}. Rerun: ${on(`hermes cron run ${j.id}`)}.`,
    j.last_run_at
      ? `Once the cause is fixed, clear the failure from Collector, on this machine: \`${fixedCommand(m, j)}\`. Leave it if the cause is not fixed.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export const JOB_OPTION = "@collector_fix";
const SEP = "|";

export const FIX_MODEL = { provider: "claude-code", model: "claude-opus-5-5" } as const;

const envPrefix = (env?: Record<string, string>) =>
  Object.entries(env ?? {})
    .map(([key, value]) => `export ${key}=${shellQuote(value)}; `)
    .join("");

export function tmuxArgs(cwd: string, prompt: string, env?: Record<string, string>): string[] {
  const dir = `"$HOME/${FIX_SESSIONS}/pane-\${TMUX_PANE#%}"`;
  const pi = `${envPrefix(env)}PATH="$HOME/.local/bin:$PATH"; exec pi --provider ${FIX_MODEL.provider} --model ${FIX_MODEL.model} --session-dir ${dir} "$0"`;
  return ["split-window", "-h", "-c", cwd, "-P", "-F", "#{pane_id}", "/bin/zsh", "-lc", pi, prompt];
}

export const openDebugSession = (
  m: DebugMachine,
  j: DebugJob,
  run = runText,
  skills: FixSkills = fixSkillsOf(config()),
) => {
  const key = fixKey(m.machine, j.id);
  const file = debugStepsFile(key);
  return openFixPane(
    key,
    debugPrompt(m, j, skills),
    `${j.name} · ${m.machine}`,
    jobTitle(j),
    run,
    file ? { [DEBUG_STEPS_ENV]: file } : undefined,
  );
};

export const NAME_OPTION = "@collector_name";
export const BORDER_FORMAT = ` #{${NAME_OPTION}} `;

export async function openPane(
  key: string,
  args: string[],
  name: string,
  run = runText,
): Promise<{ ok: true; pane: string } | { ok: false; why: string }> {
  const r = await run(onHostTmux(args), { timeout: 10 });
  if (r.error) return { ok: false, why: whyNoPane(r.error) };
  const pane = r.stdout.trim();
  if (pane) {
    await run(onHostTmux(["set", "-p", "-t", pane, JOB_OPTION, key]), { timeout: 5 });
    await run(onHostTmux(["set", "-p", "-t", pane, NAME_OPTION, name]), { timeout: 5 });
    await run(onHostTmux(["set", "-p", "-t", pane, "pane-border-format", BORDER_FORMAT]), { timeout: 5 });
    await run(onHostTmux(["set", "-w", "-t", pane, "pane-border-format", ""]), { timeout: 5 });
    await run(onHostTmux(["set", "-w", "-t", pane, "pane-border-status", "top"]), { timeout: 5 });
  }
  return { ok: true, pane };
}

export async function openFixPane(
  key: string,
  prompt: string,
  name: string,
  title: string,
  run = runText,
  env?: Record<string, string>,
): Promise<{ ok: true; pane: string } | { ok: false; why: string }> {
  const setting = readAgentSetting();
  if (setting.agent || setting.where) return launchAgent(prompt, homedir(), title, env);
  return openPane(key, tmuxArgs(homedir(), prompt, env), name, run);
}

const say = (what: string, todo: string) => {
  const host = hostSsh();
  return host ? `${what} on ${host}: ${todo} there, then click again.` : `${what}: ${todo}, then click again.`;
};

const NO_SESSION = /no server running|error connecting|no current client|no clients/i;
const NO_TMUX =
  /Executable not found in \$PATH: "tmux"|spawn tmux ENOENT|tmux: not found|tmux: command not found|command not found: tmux/i;

export const whyNoPane = (error: string) =>
  NO_SESSION.test(error)
    ? say("No tmux session is open", "start tmux")
    : NO_TMUX.test(error)
      ? say("tmux is not installed", "install it")
      : error;

export const fixKey = (machine: string, id: string) => `${machine}/${id}`;

export async function closeFixPane(
  key: string,
  run: typeof runText = runText,
  pane?: string,
): Promise<{ ok: true } | { ok: false; why: string }> {
  const open = await openFixes(run);
  const fix = open[key];
  if (!fix) return { ok: false, why: "that session is not open any more" };
  if (pane && pane !== fix.pane)
    return { ok: false, why: "the list moved under the click: read the row again, then close it" };
  const card = unblockedCard(key);
  if (card) {
    const closed = await run([expandHome("~/.local/bin/status"), "close", card], { timeout: 30 });
    if (closed.error) return { ok: false, why: `the card did not close: ${closed.error}` };
  }
  const r = await run(onHostTmux(["kill-pane", "-t", fix.pane]), { timeout: 5 });
  return r.error ? { ok: false, why: r.error } : { ok: true };
}

const UNBLOCK_PREFIX = "unblock/";
const unblockedCard = (key: string) => (key.startsWith(UNBLOCK_PREFIX) ? key.slice(UNBLOCK_PREFIX.length) : null);

export interface OpenFix {
  pane: string;
  card?: { repo: string; number: number };
  phase?: Phase;
  steps?: DebugStep;
}

export async function openFixes(run = runText): Promise<Record<string, OpenFix>> {
  const format = [`#{pane_id}`, `#{${JOB_OPTION}}`, `#{${NAME_OPTION}}`, `#{${PHASE_OPTION}}`].join(SEP);
  const r = await run(onHostTmux(["list-panes", "-a", "-F", format]), { timeout: 5 });
  return withSteps(parseFixes(r.error ? "" : r.stdout));
}

function withSteps(fixes: Record<string, OpenFix>): Record<string, OpenFix> {
  for (const [key, fix] of Object.entries(fixes)) {
    const steps = debugSteps(key);
    if (steps) fixes[key] = { ...fix, steps };
  }
  return fixes;
}

function triageCard(name: string | undefined): { repo: string; number: number } | null {
  const m = (name ?? "").match(/^triage ([\w.-]+\/[\w.-]+)#(\d+)$/);
  return m ? { repo: m[1], number: Number(m[2]) } : null;
}

export function parseFixes(out: string): Record<string, OpenFix> {
  const fixes: Record<string, OpenFix> = {};
  for (const line of out.split("\n")) {
    const [pane, key, name, phase] = line.split(SEP);
    if (!pane || !key) continue;
    const published = phaseOf(phase);
    const doing = published ? { phase: published } : {};
    if (key === TRIAGE_KEY || key.startsWith(`${TRIAGE_KEY}/`)) {
      const card = triageCard(name);
      fixes[card ? triageKey(card) : key] = { pane, ...(card ? { card } : {}), ...doing };
    } else fixes[key] = { pane, ...doing };
  }
  return fixes;
}
