import { bearer, getJson } from "./http";

export interface SuggestApis {
  vercel?: string;
  cloudflare?: string;
}

export interface SuggestTokens {
  vercel?: string | null;
  cloudflare?: string | null;
}

const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);

const words = (v: unknown): string[] =>
  list(v)
    .map((x) => (typeof x === "string" ? x.trim() : ""))
    .filter(Boolean);

const nameOf = (v: unknown) => (typeof v === "string" ? v.trim() : "");

const VERCEL_API = "https://api.vercel.com";

const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";

export function vercelSiteUrls(projects: unknown): string[] {
  const urls: string[] = [];
  for (const project of list(projects)) {
    const name = nameOf(project?.name);
    if (!name) continue;
    const alias = words(project?.targets?.production?.alias)[0];
    urls.push(`https://${alias || `${name}.vercel.app`}`);
  }
  return urls;
}

export function cloudflareSiteUrls(domains: unknown): string[] {
  return list(domains)
    .map((domain) => nameOf(domain?.name))
    .filter(Boolean)
    .map((name) => `https://${name}`);
}

async function vercelSites(api: string, token: string): Promise<string[]> {
  const teams = words(list((await getJson(`${api}/v2/teams`, bearer(token), 15)).teams).map((t: any) => t?.id));
  const urls: string[] = [];
  for (const team of [null, ...teams]) {
    const query = team ? `?limit=100&teamId=${team}` : "?limit=100";
    urls.push(...vercelSiteUrls((await getJson(`${api}/v9/projects${query}`, bearer(token), 15)).projects));
  }
  return urls;
}

async function cloudflareSites(api: string, token: string): Promise<string[]> {
  const accounts = words(list((await getJson(`${api}/accounts`, bearer(token), 15)).result).map((a: any) => a?.id));
  const urls: string[] = [];
  for (const account of accounts) {
    urls.push(
      ...cloudflareSiteUrls((await getJson(`${api}/accounts/${account}/registrar/domains`, bearer(token), 15)).result),
    );
  }
  return urls;
}

export async function suggestSites(tokens: SuggestTokens, apis: SuggestApis = {}): Promise<string[]> {
  const [vercel, cloudflare] = await Promise.all([
    tokens.vercel ? vercelSites(apis.vercel || VERCEL_API, tokens.vercel).catch(() => []) : [],
    tokens.cloudflare ? cloudflareSites(apis.cloudflare || CLOUDFLARE_API, tokens.cloudflare).catch(() => []) : [],
  ]);
  return [...new Set([...vercel, ...cloudflare])];
}
