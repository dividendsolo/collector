import { analyticsSources } from "./analytics";
import { swr } from "./cache";
import { secret } from "./env";
import { bearer, fetchWithTimeout } from "./http";

export type ImpressionWeek = { week: string; impressions: number; bySite: Record<string, number> };

export const IMPRESSIONS_SQL =
  "select to_char(date_trunc('week', day), 'YYYY-MM-DD') as week, site, sum(impressions) as impressions " +
  "from gsc_rows where day >= current_date - 97 group by 1, 2 order by 1, 3 desc";

export function impressionWeeks(rows: unknown): ImpressionWeek[] {
  if (!Array.isArray(rows)) return [];
  const byWeek = new Map<string, ImpressionWeek>();
  for (const row of rows) {
    const week = typeof row?.week === "string" ? row.week.slice(0, 10) : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) continue;
    const site = typeof row?.site === "string" ? row.site : "";
    const count = Number(row?.impressions) || 0;
    const was: ImpressionWeek = byWeek.get(week) ?? { week, impressions: 0, bySite: {} };
    was.impressions += count;
    if (site) was.bySite[site] = (was.bySite[site] ?? 0) + count;
    byWeek.set(week, was);
  }
  return [...byWeek.values()].sort((a, b) => a.week.localeCompare(b.week));
}

async function readImpressions(): Promise<ImpressionWeek[]> {
  const source = analyticsSources()[0];
  if (!source) return [];
  const token = secret(source.key);
  if (!token) return [];
  const body = {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "sql_query", arguments: { sql: IMPRESSIONS_SQL } },
  };
  const res = await fetchWithTimeout(
    `${source.url.replace(/\/+$/, "")}/api/mcp`,
    {
      method: "POST",
      headers: { ...bearer(token), "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
    },
    20,
  );
  const text = await res.text();
  const payload = JSON.parse(
    text
      .replace(/^data: /m, "")
      .trim()
      .split("\n")
      .pop() ?? "{}",
  );
  const inner = payload?.result?.content?.[0]?.text;
  return impressionWeeks(inner ? JSON.parse(inner)?.rows : undefined);
}

const cache = swr<ImpressionWeek[]>("impressions:weekly", 600_000, async () => {
  try {
    return await readImpressions();
  } catch {
    return [];
  }
});

export const impressions = () => cache.get();
