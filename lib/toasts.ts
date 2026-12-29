import { type Check, isMac, type NetworkIn, securityChecks } from "./checks";
import { clockTime, dateTime } from "./clock";
import { aiPlanFindings, githubLimitFindings, portsFinding, sshFinding } from "./findings";
import { clockText, limitLow, resetText } from "./format";
import { moveTime } from "./journey";
import { jumpHref } from "./jump";
import { noticeHref } from "./links";
import { cleanError, plainReason } from "./reasons";

export interface Toast {
  key: string;
  state: string;
  level: "error" | "warn" | "good";
  title: string;
  text: string;
  href: string;
  noDot?: boolean;
  action?: { label: string; url: string };
  dismissible?: boolean;
  acknowledges?: boolean;
}

interface ServiceIn {
  name: string;
  url: string;
  status: string;
  error: string | null;
}

interface MachineIn {
  name: string;
  network?: NetworkIn | null;
  notices?: NoticeIn[];
}

interface NoticeIn {
  key?: string;
  level?: string;
  text?: string;
  href?: string | null;
}

export interface StoreBarIn {
  ok: boolean;
  host: string | null;
  since: number | null;
}

export function serviceToasts(services: ServiceIn[] | null | undefined): Toast[] {
  const out: Toast[] = [];
  for (const s of services || []) {
    if (s.status !== "down" && s.status !== "slow") continue;
    const word = s.status === "down" ? "Down" : "Slow";
    out.push({
      key: `service:${s.url}`,
      state: s.status === "down" ? `down:${s.error ?? ""}` : "slow",
      level: s.status === "down" ? "error" : "warn",
      title: `${s.name} is ${word}`,
      text: s.error ? (plainReason(s.error) ?? cleanError(s.error)) : s.url.replace(/^https?:\/\//, ""),
      href: jumpHref("services", `service:${s.url}`),
    });
  }
  return out;
}

const NETWORK_SHOWN = 6;

export function networkToasts(machines: MachineIn[] | null | undefined): Toast[] {
  const out: Toast[] = [];
  for (const m of machines || []) {
    const found = portsFinding(m.name, m.network);
    if (!found) continue;
    const shown = found.ports.slice(0, NETWORK_SHOWN).join(", ");
    const rest = found.count - Math.min(found.count, NETWORK_SHOWN);
    out.push({
      key: `network:${m.name}`,
      state: [...found.ports].sort().join(","),
      level: "error",
      title: `${found.count === 1 ? "1 port" : `${found.count} ports`} on ${m.name} open to the internet`,
      text: `${shown}${rest ? `, and ${rest} more` : ""}`,
      href: jumpHref("network", `ports:${m.name}:internet`),
    });
  }
  return out;
}

export function sshToasts(machines: MachineIn[] | null | undefined): Toast[] {
  const out: Toast[] = [];
  for (const m of machines || []) {
    const found = sshFinding(m.name, m.network);
    if (!found?.flags.length) continue;
    const on: string[] = [];
    if (found.flags.includes("passwordauthentication")) on.push("password logins");
    if (found.flags.includes("permitrootlogin")) on.push("root login");
    out.push({
      key: `ssh:${m.name}`,
      state: on.join(","),
      level: "error",
      title: `SSH on ${m.name} allows ${on.join(" and ")}`,
      text: "Set PasswordAuthentication no and PermitRootLogin no in sshd's config, then reload sshd.",
      href: jumpHref("network", `check:${m.name}:ssh`),
    });
  }
  return out;
}

export function checkToasts(machines: { name: string; checks: Check[] }[]): Toast[] {
  const out: Toast[] = [];
  for (const m of machines) {
    for (const c of m.checks) {
      if (c.level !== "red" && c.level !== "amber") continue;
      out.push({
        key: c.id,
        state: `${c.level}:${c.value}`,
        level: c.level === "red" ? "error" : "warn",
        title: `${m.name}: ${c.problem ?? c.label}`,
        text: `${c.label}: ${c.value}`,
        href: jumpHref("network", c.id.endsWith(":internet") ? `ports:${m.name}:internet` : c.id),
        dismissible: c.level === "amber",
      });
    }
  }
  return out;
}

export type Shown = Toast & { leaving: boolean };

export function withLeaving(prev: Shown[], next: Toast[]): Shown[] {
  const out: Shown[] = next.map((t) => ({ ...t, leaving: false }));
  prev.forEach((p, i) => {
    if (out.some((t) => t.key === p.key)) return;
    const before = i === 0 ? -1 : out.findIndex((t) => t.key === prev[i - 1].key);
    out.splice(before + 1, 0, { ...p, leaving: true });
  });
  return out;
}

export function visibleToasts(all: Toast[], dismissed: Record<string, string>): Toast[] {
  return all.filter((t) => !(t.dismissible && dismissed[t.key] === t.state));
}

export function forgetFixed(
  dismissed: Record<string, string>,
  machines: { name: string; checks: Check[] }[],
): Record<string, string> {
  const green = new Set(machines.flatMap((m) => m.checks.filter((c) => c.level === "green").map((c) => c.id)));
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(dismissed)) if (!green.has(k)) out[k] = v;
  return out;
}

export function internetPortCount(machines: MachineIn[] | null | undefined): number {
  let n = 0;
  for (const m of machines || []) n += portsFinding(m.name, m.network)?.count ?? 0;
  return n;
}

export interface SecurityFix {
  machine: string;
  label: string;
  level: "amber" | "red";
}

export function securityFix(machines: MachineIn[] | null | undefined): SecurityFix | null {
  const found: SecurityFix[] = [];
  for (const m of machines || [])
    for (const c of securityChecks(m.name, m.network, isMac(m.network)))
      if (c.level === "red" || c.level === "amber") found.push({ machine: m.name, label: c.label, level: c.level });
  return found.find((f) => f.level === "red") ?? found[0] ?? null;
}

export function noticeToasts(machines: MachineIn[] | null | undefined, acks: string[] = []): Toast[] {
  const out: Toast[] = [];
  for (const m of machines || []) {
    for (const n of m.notices || []) {
      const text = (n.text || "").trim();
      if (!text || n.level === "error") continue;
      const key = n.key || text;
      if (acks.includes(key)) continue;
      const href = noticeHref(n.href);
      out.push({
        key,
        state: text,
        level: "good",
        title: text,
        text: href || "",
        href: href || jumpHref("dashboard", "attention"),
        noDot: true,
        dismissible: true,
        acknowledges: true,
      });
    }
  }
  return out;
}

export function sortToasts(all: Toast[]): Toast[] {
  const rank = { error: 0, warn: 1, good: 2 };
  return [...all].sort((a, b) => rank[a.level] - rank[b.level]);
}

export interface Flash {
  key: string;
  level: "good" | "error";
  title: string;
  text: string;
}

let flashes: Flash[] = [];
let flashSeq = 0;
const flashListeners = new Set<() => void>();
const notifyFlashes = () => {
  for (const fn of flashListeners) fn();
};

export function flash(level: "good" | "error", title: string, text = ""): void {
  const key = `flash:${++flashSeq}`;
  flashes = [...flashes, { key, level, title, text }];
  notifyFlashes();
  setTimeout(() => {
    flashes = flashes.filter((one) => one.key !== key);
    notifyFlashes();
  }, 4000);
}

export function flashToasts(list: Flash[] = flashes): Toast[] {
  return list.map((f) => ({
    key: f.key,
    state: f.key,
    level: f.level,
    title: f.title,
    text: f.text,
    href: "",
    noDot: true,
  }));
}

export function subscribeFlashes(cb: () => void): () => void {
  flashListeners.add(cb);
  return () => {
    flashListeners.delete(cb);
  };
}

export function currentFlashes(): Flash[] {
  return flashes;
}

interface LimitIn {
  used: number;
  limit: number;
  reset: number;
}

const GITHUB_NAMES = { core: "REST", graphql: "GraphQL" } as const;

const resetTime = (s: number) => clockTime(s * 1000);

export function githubToasts(
  github: { error?: string | null; core?: LimitIn; graphql?: LimitIn } | null | undefined,
  time: (reset: number) => string = resetTime,
): Toast[] {
  const out: Toast[] = [];
  for (const found of githubLimitFindings(github)) {
    if (!found.low) continue;
    out.push({
      key: found.key,
      state: found.out ? "out" : "low",
      level: "warn",
      title: `GitHub ${GITHUB_NAMES[found.name]} limit ${found.out ? "used up" : "nearly gone"}`,
      text: `${found.left.toLocaleString()} of ${found.limit.toLocaleString()} left. Resets ${time(found.reset)}.`,
      href: jumpHref("apis", "github-limit"),
      dismissible: true,
    });
  }
  return out;
}

const AI_TOASTS: Record<
  string,
  {
    name: string;
    out: string;
    low: string;
    action?: string;
    outAction?: string;
  }
> = {
  nous: {
    name: "Nous",
    out: "Nous credits are out",
    low: "Nous credits are nearly out",
    outAction: "Top up",
  },
  anthropic: {
    name: "Claude",
    out: "Claude is out",
    low: "Claude is nearly out",
    outAction: "Check for reset",
  },
};

const toastAction = (label: string | undefined, link: string | undefined) =>
  label && link ? { label, url: link } : undefined;

interface AiIn {
  provider: string;
  low?: boolean;
  left?: string | null;
  detail?: string | null;
  link?: string;
  out?: boolean;
  waits?: boolean;
  windows?: { label: string; used: number; resets: string | null; limit?: boolean }[];
}

const LIMIT_NAMES: Record<string, string> = {
  Week: "weekly",
  "5-hour session": "5-hour session",
  "5-hour window": "5-hour",
  Today: "daily",
  "This week": "weekly",
  "This month": "monthly",
};

const limitName = (w: { label: string }) => LIMIT_NAMES[w.label] || w.label.toLowerCase();

const theLimits = (ws: { label: string }[]) =>
  `the ${ws.map(limitName).join(" and ")} ${ws.length > 1 ? "limits are" : "limit is"}`;

function whyLow(a: AiIn, now: number, low = (a.windows || []).filter((w) => limitLow(w.used))): string {
  if (!low.length) return `${a.left ?? "?"} left`;
  return low
    .map((w) => {
      const reset = resetText(w.resets, now);
      return `Only ${Math.max(0, 100 - w.used)}% of the ${limitName(w)} limit is left.${reset ? ` Resets ${reset}.` : ""}`;
    })
    .join(" ");
}

function usedUpLimits(a: AiIn) {
  return (a.windows || []).filter((w) => w.limit && w.used >= 100);
}

function onTopupCredits(a: AiIn): boolean {
  return usedUpLimits(a).length > 0 && !a.waits && !a.out && a.left !== "$0.00";
}

function lastReset(usedUp: { label: string; resets: string | null }[]): string | null {
  if (usedUp.some((w) => !w.resets)) return null;
  return (
    usedUp
      .map((w) => w.resets as string)
      .sort()
      .at(-1) ?? null
  );
}

const dayKey = (at: number | Date) => dateTime(at, { year: "numeric", month: "2-digit", day: "2-digit" });

function resetWhen(iso: string | null, now: number): string {
  const text = resetText(iso, now);
  if (!text) return "";
  const at = new Date(Math.round(new Date(iso as string).getTime() / 60_000) * 60_000);
  return dayKey(at) === dayKey(now + 864e5) ? `${clockText(at)} tomorrow` : text;
}

const atOrOn = (when: string) => (/^\d/.test(when) ? "at" : "on");

function resetClause(usedUp: { label: string; resets: string | null }[], when: string): string {
  if (!when) return "";
  const names = usedUp.map(limitName).join(" and ");
  const verb = usedUp.length > 1 ? "limits reset" : "limit resets";
  return ` until the ${names} ${verb} ${atOrOn(when)} ${when}`;
}

export function creditBar(
  ai: AiIn[] | null | undefined,
  now = Date.now(),
): { text: string; short: string; href: string } | null {
  const a = (ai || []).find((x) => x.provider === "nous");
  if (!a || !onTopupCredits(a)) return null;
  const usedUp = usedUpLimits(a);
  const when = resetWhen(lastReset(usedUp), now);
  const left = a.left ? ` ${a.left} left.` : "";
  return {
    text: `Nous: on top-up credits${resetClause(usedUp, when)}.${left}`,
    short: `Nous: top-up${when ? ` until ${when}` : ""}.${left}`,
    href: a.link || jumpHref("dashboard", "ai-plans"),
  };
}

export function storeBar(
  store: StoreBarIn | null | undefined,
  now = Date.now(),
  online = true,
): { text: string } | null {
  if (online === false) return null;
  if (!store || store.ok) return null;
  const on = store.host ? ` on ${store.host}` : "";
  const at = new Date(typeof store.since === "number" ? store.since : Number.NaN);
  const since = Number.isNaN(at.getTime()) ? "" : ` since ${moveTime(at.toISOString(), { now })}`;
  return { text: `Card store${on} unreachable${since}. No agent can claim work.` };
}

const SPENT = 99;

function lockouts(a: AiIn) {
  const spent = (a.windows || []).filter((w) => (w.limit || a.provider === "anthropic") && w.used >= SPENT);
  return a.out || a.left === "$0.00" || a.left === "0%" ? spent : usedUpLimits(a);
}

const USAGE_NAMES: Record<string, string> = { nous: "Hermes", anthropic: "Claude" };

export function usageOut(a: AiIn, now = Date.now()): string | null {
  const name = USAGE_NAMES[a.provider];
  if (!name || !a.out) return null;
  const spent = lockouts(a);
  return `${name} usage ran out${resetClause(spent, resetWhen(lastReset(spent), now)).replace(/^ until /, ": stopped until ")}`;
}

function outText(a: AiIn, now: number): string {
  const spent = lockouts(a).length ? usageOut(a, now) : null;
  return spent ? `${spent}.` : "";
}

function lockoutState(a: AiIn): string[] {
  return lockouts(a).map((w) => `${w.label}@${w.resets ?? ""}`);
}

function nousLimitToast(a: AiIn, now: number): Pick<Toast, "state" | "title" | "text"> | null {
  const limits = (a.windows || []).filter((w) => w.limit);
  const usedUp = limits.filter((w) => w.used >= 100);
  if (a.waits && usedUp.length) {
    const reset = resetText(lastReset(usedUp), now);
    return {
      state: `out:${usedUp.map((w) => w.label).join(",")}`,
      title: `Nous: ${theLimits(usedUp)} used up`,
      text: `Hermes waits for the reset${reset ? ` ${/^\d/.test(reset) ? "at" : "on"} ${reset}` : ""}.`,
    };
  }
  if (a.out || a.left === "$0.00") return null;
  const low = limits.filter((w) => limitLow(w.used));
  if (!low.length) return null;
  return {
    state: `low:${low.map((w) => w.label).join(",")}`,
    title: `Nous: ${theLimits(low)} nearly used up`,
    text: whyLow(a, now, low),
  };
}

export function aiToasts(ai: AiIn[] | null | undefined, now = Date.now()): Toast[] {
  const out: Toast[] = [];
  for (const a of aiPlanFindings(ai)) {
    const t = AI_TOASTS[a.provider];
    if (!t || !a.low) continue;
    if (a.provider === "nous" && onTopupCredits(a)) continue;
    const limit = a.provider === "nous" ? nousLimitToast(a, now) : null;
    if (limit) {
      out.push({
        key: `ai:${a.provider}`,
        level: "error",
        noDot: true,
        href: a.link || jumpHref("dashboard", "ai-plans"),
        dismissible: true,
        ...limit,
      });
      continue;
    }
    const empty = !!a.out || a.left === "$0.00" || a.left === "0%";
    const action = toastAction(empty ? t.outAction : t.action, a.link);
    out.push({
      key: `ai:${a.provider}`,
      state: [a.left || "low", ...lockoutState(a)].join(" "),
      level: "error",
      noDot: true,
      title: empty ? t.out : t.low,
      text: empty ? outText(a, now) : whyLow(a, now),
      href: a.link || jumpHref("dashboard", "ai-plans"),
      ...(action ? { action } : {}),
      dismissible: true,
    });
  }
  return out;
}
