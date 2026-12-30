import fs from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { clockTime } from "../clock";
import { type PriorityAction, type PrioritySourceRow, priorityRow } from "../priority";
import { providerLimit } from "../provider-limit";
import { cleanError, HERMES_RESTARTING, reasonOr } from "../reasons";
import { isRead, type Job, type LabelFailure, type MachineRecord } from "../snapshot";
import { gatewayPid } from "./hermes";
import { overSsh, shellQuote } from "./host";
import { expandHome } from "./paths";
import { runText } from "./run";

export const LABEL_FAILURES_DIR = "~/.hermes/label-failures";
export const canRetry = (f: LabelFailure): boolean =>
  USAGE_OUT.test(f.error) ||
  HERMES_RESTARTING.test(f.error) ||
  NOT_ANSWERING.test(f.error) ||
  providerLimit(f.error) !== null;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function retryAction(failures: LabelFailure[], machine?: string): PriorityAction {
  const checks = failures.filter((f) => f.action === "check").length;
  const labels = failures.length - checks;
  const what = [
    ...(checks ? [`the waiting crew's check of ${count(checks, "card")}`] : []),
    ...(labels ? [`saving the label on ${count(labels, "card")}`] : []),
  ];
  return {
    kind: "post",
    icon: "retry",
    label: `Retry ${what.join(" and ")}`,
    ...(checks ? { tip: `The crew checks ${checks === 1 ? "it" : "them"} again right away.` } : {}),
    post: machine ? `/api/label-retry?machine=${encodeURIComponent(machine)}` : "/api/label-retry",
  };
}

const RETRY_STEPS: Record<Exclude<LabelFailure["action"], "check">, string[]> = {
  add: ["--add", "--remove"],
  remove: ["--remove"],
};

const NOT_ANSWERING = /card store at https?:\/\/([^\s:/]+)\S* is not answering/;
const USAGE_OUT = /included Hermes usage for .{1,20} is used up/i;
const RESETS = /resets at (\w{3} \d{1,2}), (\d{1,2}:\d{2} [AP]M) UTC/;
const REPO = /^[\w.-]+(\/[\w.-]+)?$/;
const LABEL = /^[\w][\w:. -]*$/;

export const labelRef = (f: Pick<LabelFailure, "repo" | "number">) => `${f.repo}#${f.number}`;

export const labelFailureKey = (machine: string) => `label/${machine}`;

function usageResets(f: LabelFailure, now: number): string {
  const m = f.error.match(RESETS);
  if (!m) return "";
  const failed = new Date(f.at * 1000);
  const year = failed.getUTCFullYear();
  const at = [year, year + 1].map((y) => Date.parse(`${m[1]} ${y} ${m[2]} UTC`)).find((t) => t >= failed.getTime());
  return at ? `, ${at > now ? "back at" : "reset at"} ${clockTime(new Date(at))}` : "";
}

function reasonOf(f: LabelFailure, down: ReadonlySet<string>): string {
  const at = clockTime(new Date(f.at * 1000));
  const host = f.error.match(NOT_ANSWERING)?.[1];
  if (!host) return reasonOr(f.error.replace(/^status: /, ""));
  return down.has(host) ? `${host} is down` : `${host} was unreachable at ${at}`;
}

function causeOf(f: LabelFailure): string {
  if (USAGE_OUT.test(f.error)) return `${f.action === "check"} usage`;
  if (HERMES_RESTARTING.test(f.error)) return `${f.action === "check"} restarting`;
  return `${f.action === "check"} ${f.error.match(NOT_ANSWERING)?.[1] ?? f.error}`;
}

export function labelFailureRows(machines: MachineRecord[], now = Date.now(), hermesBack = false): PrioritySourceRow[] {
  const down = new Set(machines.filter((m) => !isRead(m)).map((m) => m.name));
  return machines.filter(isRead).flatMap((m) => {
    const causes = new Map<string, LabelFailure[]>();
    for (const f of m.label_failures ?? []) causes.set(causeOf(f), [...(causes.get(causeOf(f)) ?? []), f]);
    return [...causes.values()].map((all): PrioritySourceRow => {
      const fails = [...all].sort((a, b) => a.at - b.at);
      const last = fails[fails.length - 1];
      const usage = USAGE_OUT.test(last.error);
      const refs = fails.map(labelRef).join(", ");
      const what = fails.length === 1 ? refs : `${fails.length} cards (${refs})`;
      const text = usage
        ? `Waiting crew stopped: Hermes usage ran out${hermesBack && m.local ? ". It is back, press Retry" : usageResets(last, now)}. ${fails.length === 1 ? "1 card" : `${fails.length} cards`} not checked`
        : `${last.action === "check" ? "Waiting crew couldn't check" : "Couldn't label"} ${what}: ${reasonOf(last, down)}`;
      return priorityRow({
        group: "cant-work",
        level: "error",
        text,
        tip: { title: text, text: cleanError(last.error), facts: [["Cards", refs]] },
        since: fails[0].at,
        act: canRetry(last)
          ? retryAction((m.label_failures ?? []).filter(canRetry), m.local ? undefined : m.name)
          : { kind: "debug", debug: { labels: { machine: m.name } } },
      });
    });
  });
}

export function labelFailurePrompt(where: string, failures: LabelFailure[]): string {
  const lines = failures.map(
    (f) =>
      `${labelRef(f)}: ${f.action === "check" ? "the waiting crew's check failed" : `${f.action} "${f.label}"`} at ${new Date(f.at * 1000).toISOString()}: ${f.error}`,
  );
  return [
    `A card label did not save, or a card's check failed, on ${where}. Find out why and say it plainly; do not retry it yourself.`,
    ...lines,
    `Each failure is a file in ${LABEL_FAILURES_DIR} there. Check whether the card store's machine was reachable at that time. Once the cause is fixed, delete the card's file, so the next run takes the card; leave the file while it is not.`,
  ].join("\n");
}

type Outcome = { ok: true } | { ok: false; why: string };

const PROFILE = /^[\w][\w.-]*$/;

const REMOTE_DIR = `"$HOME/${LABEL_FAILURES_DIR.slice(2)}/"`;

const remoteFile = (f: LabelFailure) => `${REMOTE_DIR}${shellQuote(path.basename(f.file))}`;

const REMOTE_STATUS = '"$HOME/.local/bin/status"';

export async function startCrew(
  jobs: Job[],
  profile: string | null | undefined,
  run: typeof runText = runText,
  read: (label: string) => Promise<string | null> = gatewayPid,
  uid = process.getuid?.() ?? 0,
): Promise<Outcome> {
  const job = profile ? jobs.find((j) => j.scheduler === "launchd" && j.name === profile) : undefined;
  if (!job?.id) return { ok: false, why: "this machine has no waiting crew job to start" };
  const label = String(job.id);
  if (await read(label)) return { ok: true };
  const r = await run(["/bin/launchctl", "kickstart", `gui/${uid}/${label}`], { timeout: 20, attempts: 1 });
  return r.error ? { ok: false, why: `the waiting crew did not start: ${r.error}` } : { ok: true };
}

export async function startCrewRemote(
  ssh: string,
  profile: string | null | undefined,
  run: typeof runText = runText,
): Promise<Outcome> {
  if (!ssh) return { ok: false, why: "no ssh target for this machine" };
  if (!profile || !PROFILE.test(profile))
    return { ok: false, why: "this machine has no waiting crew profile to start" };
  const r = await run(overSsh(ssh, false, ["systemctl", "--user", "start", `${profile}.service`]), {
    timeout: 20,
    attempts: 1,
  });
  return r.error ? { ok: false, why: `the waiting crew did not start: ${r.error}` } : { ok: true };
}

export async function retryLabels(
  failures: LabelFailure[],
  start: () => Promise<Outcome>,
  run: typeof runText = runText,
  dir = path.join(homedir(), LABEL_FAILURES_DIR.slice(2)),
  ssh = "",
): Promise<Outcome> {
  const status = expandHome("~/.local/bin/status");
  const fileOf = (f: LabelFailure) => path.join(dir, path.basename(f.file));
  const checks = failures.filter((f) => f.action === "check");
  for (const f of failures.filter((x) => x.action !== "check")) {
    if (!REPO.test(f.repo) || !LABEL.test(f.label)) return { ok: false, why: `not a card label: ${labelRef(f)}` };
    for (const step of RETRY_STEPS[f.action as "add" | "remove"]) {
      const r = ssh
        ? await run(overSsh(ssh, false, [REMOTE_STATUS, "label", shellQuote(labelRef(f)), step, shellQuote(f.label)]), {
            timeout: 30,
            attempts: 1,
          })
        : await run([status, "label", labelRef(f), step, f.label], { timeout: 30, attempts: 1 });
      if (r.error) return { ok: false, why: `${labelRef(f)}: ${r.error}` };
    }
    if (ssh) {
      const r = await run(overSsh(ssh, false, ["rm", "-f", remoteFile(f)]), { timeout: 30, attempts: 1 });
      if (r.error) return { ok: false, why: `${labelRef(f)}: ${r.error}` };
    } else await fs.rm(fileOf(f), { force: true });
  }
  if (!checks.length) return { ok: true };
  if (ssh) {
    const kept: [LabelFailure, string][] = [];
    for (const f of checks) {
      const r = await run(overSsh(ssh, false, ["cat", remoteFile(f)]), { timeout: 30, attempts: 1 });
      if (r.error) return { ok: false, why: `${ssh} did not answer: ${r.error}` };
      kept.push([f, r.stdout]);
    }
    const restore = (f: LabelFailure, text: string) =>
      run(overSsh(ssh, false, [`cat > ${remoteFile(f)}`]), { timeout: 30, attempts: 1, input: text });
    const removed: [LabelFailure, string][] = [];
    for (const [f, text] of kept) {
      const r = await run(overSsh(ssh, false, ["rm", "-f", remoteFile(f)]), { timeout: 30, attempts: 1 });
      if (r.error) {
        for (const [g, t] of removed) await restore(g, t);
        return { ok: false, why: `${ssh} did not answer: ${r.error}` };
      }
      removed.push([f, text]);
    }
    const started = await start();
    if (!started.ok) for (const [f, text] of removed) await restore(f, text);
    return started;
  }
  const kept = await Promise.all(checks.map(async (f) => [fileOf(f), await fs.readFile(fileOf(f), "utf8")] as const));
  await Promise.all(kept.map(([file]) => fs.rm(file, { force: true })));
  const started = await start();
  if (!started.ok) await Promise.all(kept.map(([file, text]) => fs.writeFile(file, text)));
  return started;
}
