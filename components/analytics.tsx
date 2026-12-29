"use client";

import { useRef, useState } from "react";
import { impressionWeeks, wholeWeeks } from "@/lib/channels";
import { clockDay } from "@/lib/clock";
import { tipWarm } from "@/lib/flow";
import { weekOf } from "@/lib/history";
import { READ_INTERVALS } from "@/lib/intervals";
import type {
  Analytics,
  Day,
  Funnel,
  Group,
  Revenue,
  RevenueAmount,
  SiteRead,
  WindowDays,
} from "@/lib/server/analytics";
import type { RepoStats } from "@/lib/server/github-repos";
import { type YoutubeMetric, type YoutubeRead, youtubeTotal } from "@/lib/youtube";
import { ChannelsPanel } from "./channels";
import { useApi } from "./data";
import { RepoMark } from "./repo-mark";
import { SetUpNote } from "./setup";
import { Icon, PanelHead } from "./ui";

const n = (v: number | null) => (v === null ? "—" : v.toLocaleString());

type Row = SiteRead & { id: string; source: string; from: string; to: string };

const visitorsOf = (r: Row) => (r.stats ? r.stats.totals.visitors : -1);
const byVisitors = (a: Row, b: Row) => visitorsOf(b) - visitorsOf(a) || a.site.localeCompare(b.site);

export function analyticsRows(d: Analytics | undefined): { rows: Row[]; errors: string[] } {
  const rows: Row[] = [];
  const errors: string[] = [];
  for (const s of d?.sources || []) {
    if (s.error) errors.push(`${s.name}: ${s.error}`);
    for (const site of s.sites)
      rows.push({ ...site, id: `${s.name}|${site.site}`, source: s.name, from: s.from, to: s.to });
  }
  return { rows: rows.sort(byVisitors), errors };
}

export function totalRevenue(rows: Row[]): Revenue | undefined {
  const known = rows.map((r) => r.stats?.revenue).filter((r): r is Revenue => !!r);
  if (!known.length) return undefined;
  const by = new Map<string, RevenueAmount>();
  for (const { amounts } of known)
    for (const a of amounts) {
      const was = by.get(a.currency);
      by.set(a.currency, {
        currency: a.currency,
        amount: a.amount + (was?.amount || 0),
        payments: a.payments + (was?.payments || 0),
        gross: a.gross + (was?.gross || 0),
        refunded: a.refunded + (was?.refunded || 0),
        paid: a.paid + (was?.paid || 0),
        refunds: a.refunds + (was?.refunds || 0),
      });
    }
  return { amounts: [...by.values()].sort((x, y) => y.amount - x.amount || x.currency.localeCompare(y.currency)) };
}

export function totalRow(d: Analytics | undefined): Row | null {
  const live = analyticsRows(d).rows.filter((r) => r.stats);
  if (!live.length) return null;
  const byDay = new Map<string, Day>();
  for (const r of live)
    for (const day of r.stats?.daily || []) {
      const was = byDay.get(day.day) || { day: day.day, visitors: 0, pageviews: 0 };
      byDay.set(day.day, {
        day: day.day,
        visitors: was.visitors + day.visitors,
        pageviews: was.pageviews + day.pageviews,
      });
    }
  const sum = (k: "visitors" | "pageviews") => live.reduce((a, r) => a + (r.stats?.totals[k] || 0), 0);
  const first = live[0];
  return {
    site: countText(live.length, "website", "websites"),
    id: "all",
    source: "",
    from: first.from,
    to: first.to,
    stats: {
      funnels: [],
      revenue: totalRevenue(live),
      totals: { visitors: sum("visitors"), pageviews: sum("pageviews") },
      bots: { visitors: 0, pageviews: 0 },
      goals_total: live.reduce((a, r) => a + (r.stats?.goals_total || 0), 0),
      daily: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
      pages: [],
      referrers: [],
      goals: [],
      countries: [],
      devices: [],
      browsers: [],
      imported: [],
    },
  };
}

const shiftDays = (day: string, n: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const weekStart = weekOf;

export type Week = { week: string; total: number; bySite: Record<string, number> };
export type WeeklySeries = { weeks: Week[]; sites: string[] };

export function weeklySeries(data: Analytics | undefined): WeeklySeries {
  const rows = analyticsRows(data).rows.filter((r) => r.stats);
  const byWeek = new Map<string, Week>();
  const totals = new Map<string, number>();
  for (const row of rows) {
    for (const day of row.stats?.daily || []) {
      const week = weekStart(day.day);
      const was = byWeek.get(week) || { week, total: 0, bySite: {} };
      was.total += day.visitors;
      was.bySite[row.site] = (was.bySite[row.site] || 0) + day.visitors;
      byWeek.set(week, was);
    }
    totals.set(row.site, row.stats?.totals.visitors || 0);
  }
  const from = rows.reduce((last, r) => (r.from > last ? r.from : last), "");
  const keys = [...byWeek.keys()].filter((week) => week >= from).sort();
  const weeks: Week[] = [];
  if (keys.length) {
    for (let w = keys[0]; w <= keys[keys.length - 1]; w = shiftDays(w, 7))
      weeks.push(byWeek.get(w) || { week: w, total: 0, bySite: {} });
  }
  const sites = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([site]) => site);
  return { weeks, sites };
}

export type WeeklyChange = { from: number; to: number; weeks: number; weekly: number };

export function weeklyChange(values: number[], lastIsPartial: boolean): WeeklyChange | null {
  const full = lastIsPartial ? values.slice(0, -1) : values;
  const start = full.findIndex((v) => v > 0);
  const end = full.length - 1;
  if (start < 0 || end <= start || full[end] <= 0) return null;
  const weeks = end - start;
  return { from: full[start], to: full[end], weeks, weekly: (full[end] / full[start]) ** (1 / weeks) - 1 };
}

const signedPct = (v: number) => `${v < 0 ? "\u2212" : "+"}${Math.round(Math.abs(v) * 100).toLocaleString()}%`;

export const changeText = (c: WeeklyChange): string =>
  `${c.from.toLocaleString()} \u2192 ${c.to.toLocaleString()} \u00b7 ${signedPct(c.to / c.from - 1)} \u00b7 ${signedPct(c.weekly)} a week`;

export function sparkPath(values: number[], width: number, height: number): string {
  const max = Math.max(...values, 0);
  if (!values.length || max === 0) return `M0 ${height} L${width} ${height}`;
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const pts = values.map((v, i) => [i * step, height - (v / max) * (height - 4)] as const);
  if (pts.length === 1) return `M0 ${pts[0][1]} L${width} ${pts[0][1]}`;
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const mid = (x0 + x1) / 2;
    d += ` C${mid} ${y0} ${mid} ${y1} ${x1} ${y1}`;
  }
  return d;
}

const SPARK_W = 300;
const SPARK_H = 64;

export const siteHref = (row: Row) => `#/analytics/${encodeURIComponent(row.id === "all" ? "all" : row.site)}`;

const currencyCode = (code: string) => code.trim().toUpperCase() || "USD";

export function formatMoney(cents: number, code: string): string {
  const options: Intl.NumberFormatOptions = { style: "currency", currency: currencyCode(code) };
  if (cents % 100 === 0) options.maximumFractionDigits = 0;
  try {
    return new Intl.NumberFormat("en-US", options).format(cents / 100);
  } catch {
    return `${currencyCode(code)} ${(cents / 100).toFixed(2)}`;
  }
}

const countText = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function revenueLine(a: RevenueAmount): { net: string; detail: string } {
  const money = (cents: number) => formatMoney(cents, a.currency);
  const refunds = a.refunds ? ` · ${countText(a.refunds, "refund", "refunds")}` : "";
  return {
    net: money(a.amount),
    detail: `${money(a.gross)} gross · ${money(a.refunded)} refunded · ${countText(a.paid, "payment", "payments")}${refunds}`,
  };
}

export function RevenueLines({ revenue }: { revenue?: Revenue }) {
  if (!revenue) return <span className="an-money off analytics-off">money not wired up</span>;
  if (!revenue.amounts.length)
    return (
      <span className="an-money">
        <span className="an-money-net">
          <strong>{formatMoney(0, "usd")}</strong> no payments
        </span>
      </span>
    );
  return (
    <>
      {revenue.amounts.map((a) => {
        const line = revenueLine(a);
        return (
          <span className="an-money" key={a.currency}>
            <span className="an-money-net">
              <strong>{line.net}</strong> net
            </span>
            <span className="an-money-detail">{line.detail}</span>
          </span>
        );
      })}
    </>
  );
}

function SiteCard({ row }: { row: Row }) {
  const line = row.stats
    ? sparkPath(
        row.stats.daily.map((d) => d.visitors),
        SPARK_W,
        SPARK_H,
      )
    : "";
  const body = (
    <>
      <span className="an-card-name" title={row.site}>
        {row.site}
      </span>
      {row.stats ? (
        <svg viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} preserveAspectRatio="none" aria-hidden="true">
          <path className="spark-fill" d={`${line} L${SPARK_W} ${SPARK_H} L0 ${SPARK_H} Z`} />
          <path className="spark-line" d={line} />
        </svg>
      ) : (
        <span className="pill warning">{row.error}</span>
      )}
      <span className="an-card-count">
        {row.stats ? (
          <>
            <strong>{n(row.stats.totals.visitors)}</strong> {row.stats.totals.visitors === 1 ? "visitor" : "visitors"}
          </>
        ) : null}
      </span>
      {row.stats ? <RevenueLines revenue={row.stats.revenue} /> : null}
    </>
  );
  return row.stats ? (
    <a className="an-card" href={siteHref(row)}>
      {body}
    </a>
  ) : (
    <div className="an-card off analytics-off">{body}</div>
  );
}

export function SiteCards({ data, repos = [] }: { data: Analytics | undefined; repos?: RepoStats[] }) {
  const { rows } = analyticsRows(data);
  return (
    <>
      <h2 className="an-section-name">Apps</h2>
      <div className="an-cards">
        {rows.map((r) => (
          <SiteCard key={r.id} row={r} />
        ))}
      </div>
      {repos.length ? (
        <>
          <h2 className="an-section-name">Open source</h2>
          <div className="an-section-head">
            <Icon name="eye" />
            <RepoTotals repos={repos} />
          </div>
          <div className="an-cards">
            <RepoCards repos={repos} />
          </div>
          <p className="sub analytics-sub an-note">{REPO_HINT}</p>
        </>
      ) : null}
    </>
  );
}

const GH_MARK =
  "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z";

const GithubMark = () => (
  <svg className="gh-mark" viewBox="0 0 16 16" role="img" aria-label="GitHub repo">
    <path d={GH_MARK} />
  </svg>
);

const Num = ({ v, one, many }: { v: number | null; one: string; many: string }) =>
  v === null ? null : (
    <span>
      <strong>{n(v)}</strong> {v === 1 ? one : many}
    </span>
  );

const sumOf = (values: (number | null | undefined)[]): number | null => {
  const known = values.filter((v): v is number => typeof v === "number");
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};

const REPO_HINT = "visitors, cloners: last 14 days, GitHub's own window · stars, forks, downloads: all-time";

export function RepoTotals({ repos }: { repos: RepoStats[] }) {
  const downloads = sumOf(repos.map((r) => r.downloads));
  return (
    <span className="sub analytics-sub repo-totals">
      <Num v={sumOf(repos.map((r) => r.views?.uniques))} one="visitor" many="visitors" />
      <Num v={sumOf(repos.map((r) => r.stars))} one="star" many="stars" />
      <Num v={sumOf(repos.map((r) => r.forks))} one="fork" many="forks" />
      <Num v={sumOf(repos.map((r) => r.clones?.uniques))} one="cloner" many="cloners" />
      {downloads ? <Num v={downloads} one="download" many="downloads" /> : null}
    </span>
  );
}

function RepoCard({ repo }: { repo: RepoStats }) {
  const line = sparkPath(
    repo.daily.map((d) => d.views),
    SPARK_W,
    SPARK_H,
  );
  const body = (
    <>
      <GithubMark />
      <span className="an-card-name" title={repo.repo}>
        {repo.repo.split("/").pop()}
      </span>
      {repo.daily.length ? (
        <svg viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} preserveAspectRatio="none" aria-hidden="true">
          <path className="spark-fill" d={`${line} L${SPARK_W} ${SPARK_H} L0 ${SPARK_H} Z`} />
          <path className="spark-line" d={line} />
        </svg>
      ) : null}
      <span className="an-card-count repo-counts">
        <Num v={repo.views?.uniques ?? null} one="visitor" many="visitors" />
        <Num v={repo.stars} one="star" many="stars" />
        <Num v={repo.forks} one="fork" many="forks" />
        <Num v={repo.clones?.uniques ?? null} one="cloner" many="cloners" />
        {repo.downloads ? <Num v={repo.downloads} one="download" many="downloads" /> : null}
      </span>
      {repo.error ? <span className="an-card-hint">{repo.error}</span> : null}
    </>
  );
  return (
    <a className="an-card repo" href={repo.url} target="_blank" rel="noopener">
      {body}
    </a>
  );
}

export function RepoCards({ repos }: { repos: RepoStats[] }) {
  return repos.map((r) => <RepoCard key={r.repo} repo={r} />);
}

const WK_FILLS = ["var(--wk-0)", "var(--wk-1)", "var(--wk-2)", "var(--wk-3)", "var(--wk-4)", "var(--wk-5)"] as const;
const PK_FILLS = ["var(--pk-0)", "var(--pk-1)", "var(--pk-2)", "var(--pk-3)", "var(--pk-4)", "var(--pk-5)"] as const;

const WK_W = 720;
const WK_H = 200;
const WK_PAD = 18;

export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) {
    const top = step * power;
    if (top >= value) return top;
  }
  return 10 * power;
}

export function scaledPath(values: number[], max: number, width: number, height: number): string {
  if (!values.length) return `M0 ${height} L${width} ${height}`;
  const slot = width / values.length;
  const pts = values.map((v, i) => [slot * (i + 0.5), height - (v / max) * (height - WK_PAD)] as const);
  if (pts.length === 1) return `M0 ${pts[0][1]} L${width} ${pts[0][1]}`;
  let d = `M0 ${pts[0][1]} L${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const mid = (x0 + x1) / 2;
    d += ` C${mid} ${y0} ${mid} ${y1} ${x1} ${y1}`;
  }
  return `${d} L${width} ${pts[pts.length - 1][1]}`;
}

const weekLabel = (week: string) => clockDay(`${week}T00:00:00Z`, { month: "short", day: "numeric" }, "UTC");

export function WeeklyChart({
  data,
  series,
  mode,
  impressions = [],
  noun = "visitors",
  partialWeek,
}: {
  data?: Analytics;
  series?: WeeklySeries;
  mode: "total" | "breakdown";
  impressions?: { week: string; impressions: number; bySite?: Record<string, number> }[];
  noun?: string;
  partialWeek?: boolean;
}) {
  const { weeks, sites } = series ?? weeklySeries(data);
  const left = useRef(0);
  const [warm, setWarm] = useState(false);
  if (!weeks.length) return <p className="sub analytics-sub an-note">No weeks to chart yet.</p>;
  const impBy = new Map(impressions.map((i) => [i.week, i]));
  const impValues = weeks.map((w) => impBy.get(w.week)?.impressions ?? 0);
  const stacked = [...new Set([...sites, ...impressions.flatMap((i) => Object.keys(i.bySite ?? {}))])];
  const impWeeks = weeks.findLastIndex((w) => impBy.has(w.week)) + 1;
  const hasImp = impValues.some((v) => v > 0);
  const showImp = mode === "total" && hasImp;
  const showImpBars = mode === "breakdown" && hasImp;
  const max = niceMax(Math.max(1, ...weeks.map((w) => w.total), ...(hasImp ? impValues : [])));
  const h = (v: number) => (v / max) * (WK_H - WK_PAD);
  const total = weeks.reduce((s, w) => s + w.total, 0);
  const label = `${noun.charAt(0).toUpperCase()}${noun.slice(1)} a week, ${weekLabel(weeks[0].week)} to ${weekLabel(weeks[weeks.length - 1].week)}, ${total.toLocaleString()} in total.`;
  const line = scaledPath(
    weeks.map((w) => w.total),
    max,
    WK_W,
    WK_H,
  );
  const impLine = scaledPath(impValues.slice(0, impWeeks), max, (WK_W * impWeeks) / weeks.length, WK_H);
  const lastWeek = weeks[weeks.length - 1].week;
  const partial = partialWeek ?? (weeks.length > 1 && weekStart(new Date().toISOString().slice(0, 10)) === lastWeek);
  return (
    <figure className="wk-chart" data-warm={warm || undefined}>
      <span className="wk-ys" aria-hidden="true">
        {[max, max / 2, 0].map((v) => (
          <span className="wk-y" key={v}>
            {v.toLocaleString()}
          </span>
        ))}
      </span>
      <div
        className="wk-plot"
        onPointerOver={(e) => {
          const box = (e.target as Element).closest(".wk-bar-box, .wk-dot-pt-box");
          if (box && !box.contains(e.relatedTarget as Node | null)) setWarm(tipWarm(performance.now(), left.current));
        }}
        onPointerOut={(e) => {
          const box = (e.target as Element).closest(".wk-bar-box, .wk-dot-pt-box");
          if (box && !box.contains(e.relatedTarget as Node | null)) left.current = performance.now();
        }}
      >
        {partial ? (
          <span className="wk-partial" style={{ width: `${100 / weeks.length}%` }} title="this week so far" />
        ) : null}
        {mode === "total" ? (
          <svg viewBox={`0 0 ${WK_W} ${WK_H}`} preserveAspectRatio="none" role="img" aria-label={label}>
            <path className="wk-fill" d={`${line} L${WK_W} ${WK_H} L0 ${WK_H} Z`} />
            <path className="wk-line" d={line} />
            {showImp ? <path className="wk-imp-line" d={impLine} /> : null}
          </svg>
        ) : (
          <div className="wk-bars" role="img" aria-label={label}>
            {weeks.map((w, i) => {
              const impBySite = impBy.get(w.week)?.bySite ?? {};
              const impTotalWeek = impValues[i];
              const stack = (
                kind: "visitors" | "imp",
                bySite: Record<string, number>,
                weekTotal: number,
                noun: string,
              ) => {
                let below = 0;
                return (
                  <span className={`wk-stack ${kind}`}>
                    {weekTotal > 0 ? (
                      <span className="wk-cap" style={{ bottom: `${(h(weekTotal) / WK_H) * 100}%` }}>
                        {weekTotal.toLocaleString()}
                      </span>
                    ) : null}
                    {stacked
                      .map((site) => ({ site, colour: stacked.indexOf(site) % WK_FILLS.length, v: bySite[site] || 0 }))
                      .filter((piece) => piece.v > 0)
                      .sort((x, y) => x.v - y.v)
                      .map(({ site, colour, v }) => {
                        const bottom = below;
                        below += h(v);
                        return (
                          <span
                            className="wk-bar-box"
                            key={site}
                            style={{
                              bottom: `${(bottom / WK_H) * 100}%`,
                              height: `${(h(v) / WK_H) * 100}%`,
                            }}
                          >
                            <span
                              className="wk-bar"
                              style={{ background: (kind === "imp" ? PK_FILLS : WK_FILLS)[colour] }}
                            />
                            <span className="wk-tip">
                              <strong>{v.toLocaleString()}</strong> {noun}
                              <span className="wk-tip-week">
                                {site} · {weekLabel(w.week)}
                              </span>
                            </span>
                          </span>
                        );
                      })}
                  </span>
                );
              };
              return (
                <div
                  className="wk-week"
                  key={w.week}
                  style={{ left: `${(i / weeks.length) * 100}%`, width: `${100 / weeks.length}%` }}
                >
                  {stack("visitors", w.bySite, w.total, noun)}
                  {showImpBars ? stack("imp", impBySite, impTotalWeek, "impressions") : null}
                </div>
              );
            })}
          </div>
        )}
        {showImp
          ? weeks.slice(0, impWeeks).map((w, i) => (
              <span
                className="wk-dot-pt-box imp"
                key={`imp-${w.week}`}
                style={{
                  left: `${((i + 0.5) / weeks.length) * 100}%`,
                  bottom: `${(h(impValues[i]) / WK_H) * 100}%`,
                }}
              >
                <svg viewBox="0 0 10 10" aria-hidden="true">
                  <circle className="wk-dot-pt" cx="5" cy="5" r="4" />
                </svg>
                <span className="wk-tip">
                  <strong>{impValues[i].toLocaleString()}</strong>
                  {impValues[i] === 1 ? " impression" : " impressions"}
                  <span className="wk-tip-week">{weekLabel(w.week)}</span>
                </span>
              </span>
            ))
          : null}
        {mode === "total"
          ? weeks.map((w, i) => (
              <span
                className="wk-dot-pt-box"
                key={w.week}
                style={{
                  left: `${((i + 0.5) / weeks.length) * 100}%`,
                  bottom: `${(h(w.total) / WK_H) * 100}%`,
                }}
              >
                <svg viewBox="0 0 10 10" aria-hidden="true">
                  <circle className="wk-dot-pt" cx="5" cy="5" r="4" />
                </svg>
                <span className="wk-tip">
                  <strong>{w.total.toLocaleString()}</strong> {noun}
                  <span className="wk-tip-week">{weekLabel(w.week)}</span>
                </span>
              </span>
            ))
          : null}
      </div>
      <figcaption>
        {showImp ? (
          <span className="wk-legend">
            <span className="wk-leg">
              <span className="wk-swatch visitors" />
              Visitors
            </span>
            <span className="wk-leg">
              <span className="wk-swatch imp" />
              Impressions
            </span>
          </span>
        ) : null}
        <span className="wk-axis">
          {weeks.map((w) => {
            const leader = (by: Record<string, number>) => {
              const top = Object.entries(by)
                .filter(([site]) => sites.includes(site))
                .sort((x, y) => y[1] - x[1])[0];
              return top && top[1] > 0
                ? { site: top[0], repo: data?.repos?.[top[0].trim().toLowerCase()] ?? null }
                : null;
            };
            const vis = leader(w.bySite);
            const imp = hasImp ? leader(impBy.get(w.week)?.bySite ?? {}) : null;
            return (
              <span className="wk-tick" key={w.week} style={{ width: `${100 / weeks.length}%` }}>
                {weekLabel(w.week)}
                <span className="wk-wins">
                  {vis?.repo ? (
                    <span className="wk-win visitors" title={`${vis.site} led visitors, week of ${weekLabel(w.week)}`}>
                      <RepoMark repo={vis.repo} />
                    </span>
                  ) : null}
                  {imp?.repo ? (
                    <span className="wk-win imp" title={`${imp.site} led impressions, week of ${weekLabel(w.week)}`}>
                      <RepoMark repo={imp.repo} />
                    </span>
                  ) : null}
                </span>
              </span>
            );
          })}
        </span>
      </figcaption>
    </figure>
  );
}

function Chart({ daily }: { daily: Day[] }) {
  const max = Math.max(1, ...daily.map((d) => Math.max(d.visitors, d.pageviews)));
  const slot = 720 / Math.max(1, daily.length);
  const w = Math.max(2, slot * 0.36);
  const h = (v: number) => (v / max) * 150;
  const total = (k: "visitors" | "pageviews") => daily.reduce((s, d) => s + d[k], 0);
  return (
    <figure className="an-chart">
      <figcaption>
        <span className="an-key visitors">Visitors</span>
        <span className="an-key pageviews">Pageviews</span>
        <span className="sub analytics-sub">peak {max.toLocaleString()}</span>
      </figcaption>
      <svg
        viewBox="0 0 720 160"
        role="img"
        aria-label={`Visitors and pageviews per day: ${total("visitors").toLocaleString()} visitors, ${total("pageviews").toLocaleString()} pageviews.`}
      >
        {daily.map((d, i) => (
          <g key={d.day}>
            <rect
              className="visitors"
              x={i * slot + slot * 0.1}
              y={160 - h(d.visitors)}
              width={w}
              height={h(d.visitors)}
            >
              <title>{`${d.day}: ${d.visitors.toLocaleString()} visitors`}</title>
            </rect>
            <rect
              className="pageviews"
              x={i * slot + slot * 0.1 + w + slot * 0.06}
              y={160 - h(d.pageviews)}
              width={w}
              height={h(d.pageviews)}
            >
              <title>{`${d.day}: ${d.pageviews.toLocaleString()} pageviews`}</title>
            </rect>
          </g>
        ))}
      </svg>
      <div className="an-days" style={{ gridTemplateColumns: `repeat(${daily.length}, 1fr)` }}>
        {daily.map((d, i) => (
          <span key={d.day}>{(daily.length - 1 - i) % Math.ceil(daily.length / 7) === 0 ? d.day.slice(5) : ""}</span>
        ))}
      </div>
    </figure>
  );
}

function Breakdown({ title, head, unit, rows }: { title: string; head: string; unit: string; rows: Group[] }) {
  return (
    <section className="panel">
      <PanelHead icon="list" title={title} />
      <div className="wrap">
        <table>
          <thead>
            <tr>
              <th>{head}</th>
              <th className="num">Visitors</th>
              <th className="num">{unit}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((r) => (
                <tr key={r.key}>
                  <td className="mono wide">{r.key}</td>
                  <td className="num mono">{n(r.visitors)}</td>
                  <td className="num mono">{n(r.pageviews)}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={3} className="sub analytics-sub">
                  Nothing in this window.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const pct = (value: number | null) => (value === null ? "—" : `${value.toLocaleString()}%`);

export function FunnelPanels({ funnels }: { funnels: Funnel[] }) {
  return (
    <>
      {funnels.map((f) => (
        <section className="panel an-funnel" key={f.funnel}>
          <PanelHead icon="split" title={f.funnel}>
            <span className="sub analytics-sub">
              <strong>{n(f.totals.entered)}</strong> entered · <strong>{n(f.totals.completed)}</strong> completed ·{" "}
              {pct(f.totals.conversion)} conversion
            </span>
          </PanelHead>
          <div className="wrap">
            <table>
              <thead>
                <tr>
                  <th>Step</th>
                  <th className="num">Visitors</th>
                  <th className="num">Share of first step</th>
                  <th className="num">Drop-off</th>
                </tr>
              </thead>
              <tbody>
                {f.steps.map((step, index) => (
                  <tr key={`${index}-${step.name}`}>
                    <td className="wide">
                      {step.name}
                      <span className="sub analytics-sub">{step.value ? `${step.kind} ${step.value}` : step.kind}</span>
                    </td>
                    <td className="num mono">{n(step.visitors)}</td>
                    <td className="num mono">{pct(step.conversion)}</td>
                    <td className="num mono">{pct(step.dropoff)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  );
}

export function SiteDetail({ row }: { row: Row }) {
  const s = row.stats;
  if (!s) return null;
  return (
    <>
      <section className="panel">
        <PanelHead icon="eye" title={row.site}>
          <span className="sub analytics-sub">
            {row.from} to {row.to}, the site&apos;s own days
          </span>
        </PanelHead>
        <div className="stats">
          <div className="stat">
            <span className="label">Visitors</span>
            <span className="value">{n(s.totals.visitors)}</span>
          </div>
          <div className="stat">
            <span className="label">Pageviews</span>
            <span className="value">{n(s.totals.pageviews)}</span>
          </div>
          <div className="stat">
            <span className="label">Goals</span>
            <span className="value">{n(s.goals_total)}</span>
          </div>
          <div className="stat">
            <span className="label">Revenue</span>
            <RevenueLines revenue={s.revenue} />
          </div>
        </div>
        {s.bots.pageviews > 0 ? (
          <p className="sub analytics-sub an-note">
            The bot report kept {n(s.bots.pageviews)} pageviews and {n(s.bots.visitors)} visitors out of these counts.
          </p>
        ) : null}
        {s.imported.length ? (
          <p className="sub analytics-sub an-note">
            {s.imported.length} {s.imported.length === 1 ? "day" : "days"} of this window ({s.imported[0]} to{" "}
            {s.imported[s.imported.length - 1]}) hold imported counts, with no pages and no views per source.
          </p>
        ) : null}
        <Chart daily={s.daily} />
      </section>
      <div className="an-panels">
        <Breakdown title="Pages" head="Path" unit="Views" rows={s.pages} />
        <Breakdown title="Referrers" head="Source" unit="Views" rows={s.referrers} />
        <Breakdown
          title="Goals"
          head="Goal"
          unit="Times"
          rows={s.goals.map((g) => ({ key: g.name, visitors: g.visitors, pageviews: g.count }))}
        />
        <Breakdown title="Countries" head="Country" unit="Views" rows={s.countries} />
        <Breakdown title="Devices" head="Device" unit="Views" rows={s.devices} />
        <Breakdown title="Browsers" head="Browser" unit="Views" rows={s.browsers} />
      </div>
      <FunnelPanels funnels={s.funnels} />
    </>
  );
}

const YOUTUBE_TOTALS: YoutubeMetric[] = ["views", "subscribers", "comments"];

export function YoutubePanel({ read }: { read: YoutubeRead | undefined }) {
  if (!read)
    return (
      <section className="panel">
        <PanelHead icon="play" title="YouTube" />
        <div className="wk-chart skel-card" aria-busy="true">
          <span className="skel" />
        </div>
      </section>
    );
  const weeks = read.weeks;
  const whole = weeks[0]?.partial ? weeks.slice(1) : weeks;
  const series: WeeklySeries = { weeks: weeks.map((w) => ({ week: w.week, total: w.views, bySite: {} })), sites: [] };
  const trend = (metric: YoutubeMetric) => {
    const change = weeklyChange(
      whole.map((w) => w[metric]),
      weeks.at(-1)?.partial ?? false,
    );
    return change ? <span className="wk-change">{changeText(change)}</span> : null;
  };
  return (
    <section className="panel">
      <PanelHead icon="play" title="YouTube">
        <span className="sub analytics-sub wk-heads">
          {weeks.length ? (
            <>
              {YOUTUBE_TOTALS.map((metric) => (
                <span key={metric}>
                  <strong>{youtubeTotal(weeks, metric).toLocaleString()}</strong> {metric}
                  {trend(metric)}
                </span>
              ))}
              <span className="wk-span">3 mos</span>
            </>
          ) : read.unset ? (
            <SetUpNote text="No channel chosen yet." id="youtube" what="your YouTube channel" />
          ) : (
            (read.error ?? "No channel weeks yet.")
          )}
        </span>
      </PanelHead>
      {weeks.length ? (
        <WeeklyChart series={series} mode="total" noun="views" partialWeek={weeks.at(-1)?.partial} />
      ) : null}
    </section>
  );
}

function WindowPicker({ days, setDays }: { days: WindowDays; setDays: (d: WindowDays) => void }) {
  return (
    <div className="seg">
      {([7, 28] as const).map((w) => (
        <button key={w} type="button" aria-pressed={days === w} onClick={() => setDays(w)}>
          Last {w} days
        </button>
      ))}
    </div>
  );
}

export function AnalyticsPage() {
  const [days, setDays] = useState<WindowDays>(7);
  const [mode, setMode] = useState<"total" | "breakdown">("total");
  const { data: d } = useApi<Analytics>(`/api/analytics?days=${days}`, READ_INTERVALS.analytics);
  const { data: quarter } = useApi<Analytics>("/api/analytics?days=91", READ_INTERVALS.analytics);
  const imp = quarter?.channels ? impressionWeeks(quarter.channels) : null;
  const quarterWeeks = weeklySeries(quarter).weeks;
  const quarterTotal = quarterWeeks.length ? quarterWeeks.reduce((s, w) => s + w.total, 0) : null;
  const impWeeks = imp?.weeks ?? [];
  const impTotal = impWeeks.reduce((s, w) => s + w.impressions, 0);
  const today = quarter?.sources[0]?.to ?? "";
  const visitorChange = weeklyChange(
    wholeWeeks(quarterWeeks, "", shiftDays(today || "1970-01-02", -1)).map((w) => w.total),
    false,
  );
  const impChange = weeklyChange(
    wholeWeeks(impWeeks, imp?.from ?? "", imp?.through ?? "").map((w) => w.impressions),
    false,
  );
  const repos = useApi<{ repos: RepoStats[] }>("/api/github-repos", READ_INTERVALS.githubRepos).data?.repos ?? [];
  const yt = useApi<YoutubeRead>("/api/youtube", READ_INTERVALS.youtube).data;
  const { rows, errors } = analyticsRows(d);
  const all = totalRow(d);
  return (
    <div className="page">
      <section className="panel">
        <PanelHead icon="eye">
          <span className="sub analytics-sub wk-heads">
            {quarterTotal === null ? (
              "3 mos"
            ) : (
              <>
                <span>
                  <strong>{quarterTotal.toLocaleString()}</strong>
                  {quarterTotal === 1 ? " visitor" : " visitors"}
                  {visitorChange ? <span className="wk-change">{changeText(visitorChange)}</span> : null}
                </span>
                {impTotal ? (
                  <span>
                    <strong>{impTotal.toLocaleString()}</strong>
                    {impTotal === 1 ? " impression" : " impressions"}
                    {impChange ? <span className="wk-change imp">{changeText(impChange)}</span> : null}
                  </span>
                ) : null}
                <span className="wk-span">3 mos</span>
              </>
            )}
          </span>
          <div className="tools">
            <div className="seg">
              {(["total", "breakdown"] as const).map((m) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>
                  {m === "total" ? "Total" : "Breakdown"}
                </button>
              ))}
            </div>
          </div>
        </PanelHead>
        {quarter ? (
          <WeeklyChart data={quarter} mode={mode} impressions={impWeeks} />
        ) : (
          <div className="wk-chart skel-card" aria-busy="true">
            <span className="skel" />
          </div>
        )}
      </section>
      <ChannelsPanel />
      <section className="panel">
        <PanelHead icon="eye">
          <span className="sub analytics-sub">
            {all?.stats ? (
              <>
                <strong>{n(all.stats.totals.visitors)}</strong>
                {all.stats.totals.visitors === 1 ? " visitor" : " visitors"} in the last {days} days, read every 5
                minutes
              </>
            ) : (
              "read from each analytics source every 5 minutes"
            )}
          </span>
          <div className="tools">
            <WindowPicker days={days} setDays={setDays} />
          </div>
        </PanelHead>
        {!d ? (
          <div className="an-cards" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div className="an-card off analytics-off skel-card" key={i}>
                <span className="skel short" />
                <span className="skel" />
              </div>
            ))}
          </div>
        ) : rows.length || repos.length ? (
          <SiteCards data={d} repos={repos} />
        ) : (
          <p className="sub analytics-sub an-note">
            {errors.length ? (
              errors.join("; ")
            ) : (
              <SetUpNote text="No analytics sources yet." id="service-analytics" what="site analytics" />
            )}
          </p>
        )}
        {rows.length && errors.length ? <p className="sub analytics-sub an-note">{errors.join("; ")}</p> : null}
      </section>
      <YoutubePanel read={yt} />
    </div>
  );
}

export function AnalyticsSitePage({ site }: { site: string }) {
  const [days, setDays] = useState<WindowDays>(7);
  const { data: d } = useApi<Analytics>(`/api/analytics?days=${days}`, READ_INTERVALS.analytics);
  const row = site === "all" ? totalRow(d) : (analyticsRows(d).rows.find((r) => r.site === site) ?? null);
  return (
    <div className="page">
      <div className="an-site-bar">
        <a className="btn ghost back" href="#/analytics">
          <Icon name="back" />
          All sites
        </a>
        <WindowPicker days={days} setDays={setDays} />
      </div>
      {!d ? (
        <section className="panel">
          <div className="sub analytics-sub an-note">Reading {site}…</div>
        </section>
      ) : row?.stats ? (
        <SiteDetail key={`${row.id}|${days}`} row={row} />
      ) : (
        <section className="panel">
          <p className="err wide" role="alert">
            {row?.error ? `${site}: ${row.error}` : `${site} is not in any analytics source.`}
          </p>
        </section>
      )}
    </div>
  );
}
