import fs from "node:fs";
import path from "node:path";
import { type ChainMachine, providerSlug, type RemovalPlan, removalPlan } from "../providers";
import { swr } from "./cache";
import { catalogProviders } from "./catalog";
import { type Config, config, configToWrite, writeConfig, xSkillOf } from "./config";
import { hermesEnv } from "./env";
import { hermesPython } from "./hermes-python";
import { onHost } from "./host";
import { bearer, getJson, why } from "./http";
import { snapshot } from "./machines";
import { HERMES_HOME } from "./paths";
import { run, runText } from "./run";
import { check } from "./services";

export const AI_LOW_USD = 5;
export { AI_LOW_PERCENT } from "../format";

import { AI_LOW_PERCENT, limitLow, resetText } from "../format";

export interface AiRow {
  provider: string;
  profiles: number;
  link?: string;
  kind: "plan" | "usage";
  plan?: string | null;
  left?: string | null;
  detail?: string | null;
  note?: string;
  low?: boolean;
  out?: boolean;
  alert?: string;
  waits?: boolean;
  removal?: RemovalPlan;
  shownOnly?: boolean;
  windows?: { label: string; used: number; resets: string | null; low?: boolean; left?: string; limit?: boolean }[];
}
type Reading = Omit<AiRow, "provider" | "profiles" | "link" | "kind" | "removal">;

const NOUS_SCRIPT = `
import json
from hermes_cli.nous_account import get_nous_portal_account_info
info = get_nous_portal_account_info(force_fresh=True)
access, sub = getattr(info, "paid_service_access_info", None), getattr(info, "subscription", None)
print(json.dumps({"logged_in": bool(getattr(info, "logged_in", False)), "plan": getattr(sub, "plan", None),
                  "usable": getattr(access, "total_usable_credits", None), "monthly": getattr(sub, "monthly_credits", None), "charge": getattr(sub, "monthly_charge", None),
                  "plan_left": getattr(access, "subscription_credits_remaining", None),
                  "topup": getattr(access, "purchased_credits_remaining", None),
                  "renews": getattr(sub, "current_period_end", None),
                  "usage_window": (getattr(info, "raw_account", None) or {}).get("usage_window")}))
`;
const linksOf = (cfg: Config): Record<string, string> =>
  cfg.ai_links && typeof cfg.ai_links === "object" ? cfg.ai_links : {};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

export function renewsText(iso: string | null | undefined, now = new Date()): string {
  const end = new Date(iso || "");
  if (Number.isNaN(end.getTime())) return "";
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((day(end) - day(now)) / 86_400_000);
  const when = `${MONTHS[end.getMonth()]} ${end.getDate()}`;
  return days > 0 ? `in ${days} ${days === 1 ? "day" : "days"} (${when})` : `today (${when})`;
}

export const NOUS_TOPUP_USD = 25;

export function nousTopup(left: number, size = NOUS_TOPUP_USD) {
  return {
    label: `Top-up ($${size})`,
    used: Math.round(Math.min(100, Math.max(0, (1 - left / size) * 100))),
    resets: null,
    left: `$${left.toFixed(2)} of $${size} left`,
  };
}

export function nousNote(data: any, err?: string | null): string {
  if (data && data.logged_in === false) return "Nous signed out. Run: hermes auth add nous";
  return `Could not read the Nous portal: ${err || "no answer"}`;
}

async function nous(): Promise<Reading> {
  const [data, err] = await hermesPython<any>(NOUS_SCRIPT, run);
  if (!data?.logged_in) return { note: nousNote(data, err) };
  return nousReading(data);
}

export function nousGauge(g: any) {
  const label = typeof g?.label === "string" && g.label ? g.label : String(g?.id ?? "");
  const at = isNum(g?.resets_at_ms) ? new Date(g.resets_at_ms) : null;
  return {
    label,
    limit: true,
    used: Math.floor(g.used_bp / 100),
    resets: at && !Number.isNaN(at.getTime()) ? at.toISOString() : null,
  };
}

export function nousReading(data: any): Reading {
  const usable = data.usable;
  const topup = isNum(data.topup) ? data.topup : usable;
  const topupWindow = isNum(topup) ? nousTopup(topup) : null;
  const charge = isNum(data.charge) && data.charge > 0 ? data.charge : null;
  const planUsed =
    isNum(data.monthly) && data.monthly > 0 && isNum(data.plan_left)
      ? Math.round(Math.min(100, Math.max(0, (1 - data.plan_left / data.monthly) * 100)))
      : null;
  const planLabel = charge !== null ? `Plan ($${charge.toFixed(0)}/month)` : "Plan credits";
  const uw = data.usage_window || {};
  const gauges = (Array.isArray(uw.gauges) ? uw.gauges : []).filter((g: any) => isNum(g?.used_bp)).map(nousGauge);
  const going = typeof uw.keep_going_on_credits === "boolean" ? uw.keep_going_on_credits : null;
  return {
    plan: charge !== null ? `${data.plan} ($${charge.toFixed(0)}/month)` : data.plan,
    left: isNum(topup) ? `$${topup.toFixed(2)}` : null,
    windows: [
      ...(planUsed === null ? [] : [{ label: planLabel, used: planUsed, resets: data.renews ?? null }]),
      ...gauges,
      ...(topupWindow ? [topupWindow] : []),
    ],
    detail:
      going === null
        ? undefined
        : going
          ? "Past a limit, Hermes keeps going on the top-up."
          : "Past a limit, Hermes waits for the reset; the top-up is not used.",
    ...(going === false ? { waits: true } : {}),
    low: gauges.some((g: { used: number }) => limitLow(g.used)) || (isNum(usable) && usable < AI_LOW_USD),
    out: (going === false && gauges.some((g: { used: number }) => g.used >= 100)) || (isNum(usable) && usable < 0.005),
  };
}

export const MINIMAX_REASONS: Record<number, string> = {
  2062: "No active MiniMax Coding Plan",
};

export function minimaxNote(plan: any): string {
  const code = plan?.status_code;
  if (typeof code === "number" && MINIMAX_REASONS[code]) return MINIMAX_REASONS[code];
  const msg = typeof plan?.status_msg === "string" ? plan.status_msg.trim() : "";
  return msg || "MiniMax returned no plan";
}

export function minimaxReading(d: any): Reading {
  const plan = d?.base_resp;
  if (plan && typeof plan.status_code === "number" && plan.status_code !== 0)
    return { note: minimaxNote(plan), out: true };
  const m = (d?.model_remains || []).find((x: any) => x.model_name === "general");
  if (!m) return { note: "MiniMax returned no plan" };
  const now = m.current_interval_remaining_percent;
  const week = m.current_weekly_remaining_percent;
  const pct = (v: unknown) => (isNum(v) ? Math.round(v) : null);
  const nowP = pct(now);
  const weekP = pct(week);
  const ms = (v: number) => (v ? new Date(v).toISOString() : null);
  return {
    plan: "Coding plan",
    left: nowP === null ? undefined : `${nowP}%`,
    windows: [
      { label: "5-hour window", used: 100 - (nowP ?? 100), resets: ms(m.end_time) },
      { label: "Week", used: 100 - (weekP ?? 100), resets: ms(m.weekly_end_time) },
    ],
    detail: nowP === null || weekP === null ? undefined : `of this 5-hour window, ${weekP}% of the week`,
    low: Math.min(nowP ?? 100, weekP ?? 100) < AI_LOW_PERCENT,
    out: Math.min(nowP ?? 100, weekP ?? 100) <= 0,
  };
}

async function minimax(): Promise<Reading> {
  const key = hermesEnv().MINIMAX_API_KEY;
  if (!key) return { note: "No MINIMAX_API_KEY in ~/.hermes/.env" };
  let d: any;
  try {
    d = await getJson("https://api.minimax.io/v1/api/openplatform/coding_plan/remains", bearer(key));
  } catch (e) {
    return { note: `Could not read the MiniMax plan: ${why(e).slice(0, 80)}` };
  }
  return minimaxReading(d);
}

export function kimiReading(d: any): Reading {
  const u = d?.usages || {};
  const five = u.limit_5h,
    week = u.limit_7d;
  if (!five && !week) return { note: "Kimi returned no plan" };
  const pct = (r: unknown) => (isNum(r) ? Math.round(r * 100) : 0);
  const now = 100 - pct(five?.used_ratio);
  const wk = 100 - pct(week?.used_ratio);
  return {
    plan: "Coding plan",
    left: `${now}%`,
    windows: [
      { label: "5-hour window", used: pct(five?.used_ratio), resets: five?.reset_time ?? null },
      { label: "Week", used: pct(week?.used_ratio), resets: week?.reset_time ?? null },
    ],
    detail: `of this 5-hour window, ${wk}% of the week`,
    low: Math.min(now, wk) < AI_LOW_PERCENT,
    out: Math.min(now, wk) <= 0,
  };
}

async function kimi(): Promise<Reading> {
  const key = hermesEnv().KIMI_API_KEY;
  if (!key) return { note: "No KIMI_API_KEY in ~/.hermes/.env" };
  try {
    return kimiReading(await getJson("https://api.kimi.com/coding/v1/usages", bearer(key)));
  } catch (e) {
    return { note: `Could not read the Kimi plan: ${why(e).slice(0, 80)}` };
  }
}

const CLAUDE_LOGIN_ITEM = "Claude Code-credentials";
const CLAUDE_KEYCHAIN_READ = ["security", "find-generic-password", "-s", CLAUDE_LOGIN_ITEM, "-w"];
const NO_LOGIN = "No Claude Code login in the macOS Keychain: sign in to Claude Code";

export const claudeLoginCommand = (): string[] => onHost(CLAUDE_KEYCHAIN_READ);

export interface ClaudeOAuth {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  subscriptionType?: string;
  rateLimitTier?: string;
}

export function claudeLogin(raw: string | null, now = Date.now()): { login: ClaudeOAuth } | { note: string } {
  if (raw === null) return { note: NO_LOGIN };
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { note: "Claude Code login is not JSON" };
  }
  const login = parsed?.claudeAiOauth;
  if (typeof login?.accessToken !== "string" || !login.accessToken)
    return { note: "Claude Code login holds no access token" };
  if ((login.expiresAt || 0) / 1000 < now / 1000)
    return { note: "Claude Code login expired: open Claude Code to renew it" };
  return { login: login as ClaudeOAuth };
}

export async function readKeychainLogin(): Promise<{ login: ClaudeOAuth } | { note: string }> {
  const r = await runText(claudeLoginCommand(), { attempts: 1, timeout: 15 });
  if (!r.ok) {
    const said = r.error || "";
    if (/could not be found|not found/i.test(said)) return { note: NO_LOGIN };
    return { note: `Could not read the macOS Keychain: ${said.slice(0, 80)}` };
  }
  return claudeLogin(r.stdout.trim() || null);
}

async function anthropic(): Promise<Reading> {
  const plan0 = "Claude subscription";
  const read = await readKeychainLogin();
  if ("note" in read) return { plan: plan0, note: read.note };
  const login = read.login;
  const headers = { ...bearer(login.accessToken), "anthropic-beta": "oauth-2025-04-20" };
  let d: any;
  try {
    d = await getJson("https://api.anthropic.com/api/oauth/usage", headers);
  } catch (e) {
    return { plan: plan0, note: `Could not read Claude usage: ${why(e).slice(0, 80)}` };
  }
  let profile: any = null;
  try {
    profile = await getJson("https://api.anthropic.com/api/oauth/profile", headers);
  } catch {
    profile = null;
  }
  return claudeReading(d, profile, login);
}

const CLAUDE_PLANS: Record<string, string> = {
  max: "Claude Max",
  pro: "Claude Pro",
  claude_max: "Claude Max",
  claude_pro: "Claude Pro",
};

export function claudeReading(d: any, profile: any, login: any): Reading {
  const org = profile?.organization || {};
  const kind = org.organization_type || login?.subscriptionType || "";
  const tier = (org.rate_limit_tier || login?.rateLimitTier || "").match(/(\d+x)$/);
  const plan = (CLAUDE_PLANS[kind] || "Claude subscription") + (tier ? ` (${tier[1]})` : "");
  const session = d?.five_hour || null;
  const week = d?.seven_day || {};
  const wUsed = Math.round(week.utilization || 0);
  const sUsed = session ? Math.round(session.utilization || 0) : null;
  const weekText = `${100 - wUsed}% of the week (resets ${resetText(week.resets_at)})`;
  const left = Math.min(100 - wUsed, sUsed == null ? 100 : 100 - sUsed);
  return {
    plan,
    left: `${sUsed == null ? 100 - wUsed : 100 - sUsed}%`,
    windows: [
      ...(session ? [{ label: "5-hour session", used: sUsed as number, resets: session.resets_at ?? null }] : []),
      { label: "Week", used: wUsed, resets: week.resets_at ?? null },
    ],
    detail: session
      ? `of this 5-hour session (resets ${resetText(session.resets_at)}), ${weekText}`
      : `left: ${weekText}`,
    low: left < AI_LOW_PERCENT,
    out: left <= 0,
  };
}

export const xSearchSkill = (cfg: Config = config()): string | null => xSkillOf(cfg);

export const grokNoLogin = (skill: string | null = xSearchSkill()): Reading => ({
  plan: "Grok subscription",
  note: "No Grok login in Hermes",
  low: true,
  alert: skill ? `Grok: no login in Hermes, so ${skill} cannot search X` : "Grok: no login in Hermes",
});

export const grokLoginFailed = (error: string | null, skill: string | null = xSearchSkill()): Reading => ({
  plan: "Grok subscription",
  note: `Login failed (${error}): log in again${skill ? ` for ${skill}` : ""}`,
  low: true,
  alert: skill ? `Grok login failed, so ${skill} cannot search X: log in again` : "Grok login failed: log in again",
});

async function grok(): Promise<Reading> {
  let token: string;
  try {
    token = JSON.parse(fs.readFileSync(path.join(HERMES_HOME, "auth.json"), "utf8")).providers["xai-oauth"].tokens
      .access_token;
    if (!token) throw new Error();
  } catch {
    return grokNoLogin();
  }
  const c = await check({ name: "grok", url: "https://api.x.ai/v1/models", headers: bearer(token) });
  if (c.status === "down") return grokLoginFailed(c.error);
  return { plan: "Grok subscription", note: "Login OK (xAI has no usage API for subscriptions)" };
}

const READERS: Record<string, () => Promise<Reading>> = { nous, minimax, anthropic, xai: grok, "kimi-coding": kimi };
const KIND: Record<string, "usage"> = { nous: "usage" };

const slugBase = (slug: string) => slug.split("-")[0];
export const readerFor = (slug: string): (() => Promise<Reading>) | undefined =>
  READERS[slug] || READERS[slugBase(slug)];
const linkFor = (slug: string, cfg: Config = config()): string | undefined => {
  const links = linksOf(cfg);
  return links[slug] || links[slugBase(slug)];
};
const READABLE = ["anthropic", "nous", "kimi-coding", "minimax", "xai-oauth"];
export const readableProviders = (): string[] => READABLE.filter((slug) => !!readerFor(slug));

const listedProviders = (cfg: Config = config()): string[] =>
  Array.isArray(cfg.aiProviders) ? cfg.aiProviders.filter((s): s is string => typeof s === "string") : [];

export function showProvider(slug: string): string[] {
  const cfg = configToWrite();
  const list = listedProviders(cfg);
  const next = list.includes(slug) ? list : [...list, slug];
  writeConfig({ ...cfg, aiProviders: next });
  return next;
}

export function hideProvider(slug: string): string[] {
  const cfg = configToWrite();
  const next = listedProviders(cfg).filter((s) => s !== slug);
  writeConfig({ ...cfg, aiProviders: next });
  return next;
}

export function shownSlugs(machines: ChainMachine[], listed: string[] = listedProviders()): string[] {
  const used = providerRows(machines, new Set()).map(([slug]) => slug);
  return [...new Set([...used, ...listed])];
}

export const knownProvider = (slug: string, catalog: ReadonlySet<string>): boolean =>
  !catalog.size || catalog.has(slug) || !!readerFor(slug) || !!linkFor(slug);

const providerUse = (machines: ChainMachine[]): Map<string, { profiles: Set<string>; machines: Set<string> }> => {
  const use = new Map<string, { profiles: Set<string>; machines: Set<string> }>();
  for (const m of machines)
    for (const prof of m.profiles || [])
      for (const provider of new Set([prof.provider, ...(prof.fallbacks || [])])) {
        if (!provider) continue;
        const slug = providerSlug(provider);
        const seen = use.get(slug) || { profiles: new Set<string>(), machines: new Set<string>() };
        seen.profiles.add(prof.name || "");
        seen.machines.add(m.name);
        use.set(slug, seen);
      }
  return use;
};

export function providerRows(machines: ChainMachine[], catalog: ReadonlySet<string>): [string, number][] {
  return [...providerUse(machines)]
    .filter(([slug]) => knownProvider(slug, catalog))
    .map(([slug, seen]): [string, number] => [slug, seen.profiles.size])
    .sort((a, b) => b[1] - a[1]);
}

export function unknownProviders(
  machines: ChainMachine[],
  catalog: ReadonlySet<string>,
): { provider: string; machines: string[] }[] {
  return [...providerUse(machines)]
    .filter(([slug]) => !knownProvider(slug, catalog))
    .map(([slug, seen]) => ({ provider: slug, machines: [...seen.machines].sort() }))
    .sort((a, b) => a.provider.localeCompare(b.provider));
}

export async function readAll(): Promise<{ at: number; providers: AiRow[] }> {
  const [snap, catalog] = await Promise.all([snapshot.get(), catalogProviders()]);
  const rows = providerRows(snap.machines, catalog);
  const have = new Set(rows.map(([slug]) => slug));
  const listed = [...new Set(listedProviders())].filter((slug) => !have.has(slug));
  const all = [
    ...rows.map(([slug, profiles]): [string, number, boolean] => [slug, profiles, false]),
    ...listed.map((slug): [string, number, boolean] => [slug, 0, true]),
  ];
  const providers = await Promise.all(
    all.map(async ([slug, profiles, shownOnly]) => {
      const reader = readerFor(slug);
      const row: Reading = reader ? await reader() : { note: "Subscription login, no usage API" };
      return {
        ...row,
        provider: slug,
        profiles,
        link: linkFor(slug),
        kind: KIND[slug] || KIND[slugBase(slug)] || "plan",
        ...(shownOnly ? { shownOnly: true } : { removal: removalPlan(snap.machines as ChainMachine[], slug) }),
      } as AiRow;
    }),
  );
  return { at: Date.now() / 1000, providers };
}

export const ai = swr("ai", 300_000, readAll);
export const lastAi = () => ai.peek()?.providers ?? [];

export type Ai = Awaited<ReturnType<typeof readAll>>;
