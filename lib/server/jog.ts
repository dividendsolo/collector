import { swr } from "./cache";
import { secret } from "./env";
import { ghApi } from "./gh";
import { bearer, getJson, HttpError, why } from "./http";
import { mergeRuns, readRunStore, writeRunStore } from "./jog-runs";
import { JOG_RUNS_PATH } from "./paths";
import { StateFileError } from "./state-file";

const API = "https://usejog.com/api";
const FREE_MINUTES = 5000;
const MAX_PAGES = 10;
const ROUTE_VERSION = "4";
const RUNS_ROUTE_VERSION = "5";
export const JOG_TOPUP_USD = 23;

export interface JogRun {
  at?: string;
  size?: string;
  seconds?: number;
  cost?: number;
}

export interface JogUsage {
  error?: string | null;
  unset?: true;
  used?: number;
  limit?: number;
  reset?: number;
  runs?: number;
  accounts?: string[];
  credit?: { used: number; size: number; left: number; missingBefore: number | null } | null;
}

const runAt = (r: JogRun) => Math.floor(Date.parse(String(r.at ?? "")) / 1000);

export function sizeWeight(size?: string): number {
  const match = /^jog(-max)?(?:-(\d+)vcpu)?$/.exec(
    String(size ?? "")
      .trim()
      .toLowerCase(),
  );
  if (!match) return 1;
  const vcpus = Number(match[2] ?? 2);
  const weight = Number.isFinite(vcpus) && vcpus >= 2 ? vcpus / 2 : 1;
  return match[1] ? weight * 2 : weight;
}

export function monthStart(at: number): number {
  const d = new Date(at * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
}

export function resetAt(at: number): number {
  const d = new Date(at * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000;
}

export function monthUsage(pages: JogRun[][], at: number): { used: number; runs: number } {
  const from = monthStart(at);
  let minutes = 0;
  let runs = 0;
  for (const page of pages)
    for (const r of page) {
      if (!(runAt(r) >= from)) continue;
      minutes += ((Number(r.seconds) || 0) / 60) * sizeWeight(r.size);
      runs++;
    }
  return { used: minutes, runs };
}

export function jogTopupUsd(set = secret("JOG_TOPUP_USD")): number {
  const usd = Number(String(set ?? "").trim());
  return Number.isFinite(usd) && usd > 0 ? usd : JOG_TOPUP_USD;
}

export function jogTopupAt(now: number, set = secret("JOG_TOPUP_AT")): number {
  const at = Math.floor(Date.parse(String(set ?? "").trim()) / 1000);
  return Number.isFinite(at) ? at : monthStart(now);
}

export function creditUsed(runs: JogRun[], free: number): number {
  const months = new Map<number, JogRun[]>();
  for (const r of runs) {
    const at = runAt(r);
    if (!Number.isFinite(at)) continue;
    const month = monthStart(at);
    const list = months.get(month);
    if (list) list.push(r);
    else months.set(month, [r]);
  }
  let dollars = 0;
  for (const month of [...months.keys()].sort((a, b) => a - b)) {
    let left = free;
    for (const r of (months.get(month) || []).sort((a, b) => runAt(a) - runAt(b))) {
      const minutes = ((Number(r.seconds) || 0) / 60) * sizeWeight(r.size);
      if (minutes <= 0) continue;
      const paid = Math.max(0, minutes - left);
      left = Math.max(0, left - minutes);
      dollars += ((Number(r.cost) || 0) / 1e6) * (paid / minutes);
    }
  }
  return dollars;
}

export function missingToken(token: string): string | null {
  return token ? null : "JOG_TOKEN is not in .env (make one at usejog.com/account/-/tokens)";
}

export function loginCandidates(override: string, logins: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const raw of [override, ...logins]) {
    const login = String(raw ?? "").trim();
    if (!/^[A-Za-z0-9-]+$/.test(login)) continue;
    if (!out.some((l) => l.toLowerCase() === login.toLowerCase())) out.push(login);
  }
  return out;
}

export async function accountsThatAnswer<T>(
  candidates: string[],
  ask: (login: string) => Promise<T>,
  status: (e: unknown) => number | null,
): Promise<{ accounts: { login: string; advice: T }[]; error: string | null }> {
  const accounts: { login: string; advice: T }[] = [];
  let other: string | null = null;
  for (const login of candidates) {
    try {
      accounts.push({ login, advice: await ask(login) });
    } catch (e) {
      const code = status(e);
      if (code === 401) return { accounts: [], error: jogError(401) };
      if (code !== 404) other = code === null ? why(e).slice(0, 80) : jogError(code);
    }
  }
  return {
    accounts,
    error: accounts.length
      ? null
      : (other ??
        `no Jog account among ${candidates.join(", ")} (a token reads the accounts of the person who made it)`),
  };
}

export function jogError(code: number): string {
  if (code === 400) return "Jog refused the read (bad_request)";
  if (code === 401) return "the Jog token ended or was revoked (make a new one at usejog.com/account/-/tokens)";
  if (code === 403) return "this Jog token cannot read advice (only the account's owners can)";
  if (code === 404) return "no Jog account with that login, or this token does not reach it";
  if (code === 409) return "Jog changed its answer since this Collector was built (a newer Collector reads it)";
  if (code === 503) return "Jog is busy (it is read again shortly)";
  return `Jog answered ${code}`;
}

async function knownLogins(): Promise<string[]> {
  const [user, orgs] = await Promise.all([
    ghApi<{ login?: string }>("user", { timeout: 10 }),
    ghApi<{ login?: string }[]>("user/orgs", { timeout: 15 }),
  ]);
  const logins = orgs.ok ? orgs.data.map((o) => o?.login) : [];
  return [user.ok ? user.data.login : undefined, ...logins].filter((l): l is string => Boolean(l));
}

const adviceUrl = (login: string, path: string) => `${API}/orgs/${encodeURIComponent(login)}/${path}`;

export function nextPageQuery(next: unknown): URLSearchParams {
  return new URLSearchParams({ after: typeof next === "string" ? next : JSON.stringify(next) });
}

export function coveredFrom(windowStart: unknown, runs: JogRun[], complete: boolean): number | null {
  const start = Math.floor(Date.parse(String(windowStart ?? "")) / 1000);
  if (complete && Number.isFinite(start)) return start;
  const times = runs.map(runAt).filter(Number.isFinite);
  return times.length ? Math.min(...times) : null;
}

export function missingBefore(since: number | null, from: number): number | null {
  return since === null || since > from ? since : null;
}

async function runsSince(
  login: string,
  until: unknown,
  auth: Record<string, string>,
  from: number,
): Promise<{ runs: JogRun[]; complete: boolean }> {
  const runs: JogRun[] = [];
  let q = new URLSearchParams(until ? { until: String(until) } : {});
  for (let page = 0; page < MAX_PAGES; page++) {
    const answer = await getJson<any>(
      `${adviceUrl(login, "advice/runs")}?${q}`,
      { ...auth, "Jog-Route-Version": RUNS_ROUTE_VERSION },
      20,
    );
    const got: JogRun[] = answer?.runs || [];
    runs.push(...got);
    if (answer?.next == null) return { runs, complete: true };
    if (!got.some((r) => runAt(r) >= from)) break;
    q = nextPageQuery(answer.next);
  }
  return { runs, complete: false };
}

const cache = swr<JogUsage>("jog", 5 * 60_000, async () => {
  const token = secret("JOG_TOKEN");
  const missing = missingToken(token);
  if (missing) return { error: missing, unset: true };
  const now = Math.floor(Date.now() / 1000);
  const auth = { ...bearer(token), "Jog-Route-Version": ROUTE_VERSION };
  const override = secret("JOG_ACCOUNT").trim();
  const candidates = loginCandidates(override, override ? [] : await knownLogins());
  if (!candidates.length)
    return { error: "no GitHub login to ask Jog about (gh is not signed in, and JOG_ACCOUNT is not in .env)" };
  try {
    const { accounts, error } = await accountsThatAnswer(
      candidates,
      (login) => getJson(adviceUrl(login, "advice"), auth, 20),
      (e) => (e instanceof HttpError ? e.code : null),
    );
    if (!accounts.length) return { error };
    const from = monthStart(jogTopupAt(now));
    const until = accounts[0]?.advice?.window?.end;
    const runs: JogRun[] = [];
    const starts: (number | null)[] = [];
    for (const account of accounts) {
      const read = await runsSince(account.login, until, auth, from);
      runs.push(...read.runs);
      starts.push(coveredFrom(account.advice?.window?.start, read.runs, read.complete));
    }
    const covered = starts.every((s) => s !== null) ? Math.max(...(starts as number[])) : null;
    const store = mergeRuns(readRunStore(JOG_RUNS_PATH), runs, covered);
    writeRunStore(JOG_RUNS_PATH, store);
    const month = monthUsage([runs], now);
    const free = FREE_MINUTES * accounts.length;
    const size = jogTopupUsd();
    const credit = creditUsed(
      Object.values(store.runs).filter((r) => runAt(r) >= from),
      free,
    );
    return {
      used: Math.round(month.used),
      limit: free,
      reset: resetAt(now),
      runs: month.runs,
      accounts: accounts.map((a) => a.login),
      credit: { used: credit, size, left: Math.max(0, size - credit), missingBefore: missingBefore(store.since, from) },
    };
  } catch (e) {
    if (e instanceof StateFileError) return { error: e.message };
    return { error: e instanceof HttpError ? jogError(e.code) : why(e).slice(0, 80) };
  }
});

export const jogUsage = () => cache.get();
