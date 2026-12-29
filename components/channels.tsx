"use client";

import { useState } from "react";
import {
  CHANNELS,
  type ChannelId,
  type ChannelReport,
  type ChannelRow,
  channelRows,
  channelSites,
  channelTotals,
  type Detail,
  ringSlices,
  shareText,
  throughDay,
  topKeys,
  topTerms,
} from "@/lib/channels";
import { clockDay } from "@/lib/clock";
import { READ_INTERVALS } from "@/lib/intervals";
import type { Analytics, WindowDays } from "@/lib/server/analytics";
import { useApi } from "./data";
import { Icon, PanelHead } from "./ui";

type Measure = "impressions" | "visitors";

const IMPRESSION_CHANNELS: readonly ChannelId[] = ["google", "google-ai", "bing", "youtube", "x"];

const count = (v: number | null) => (v === null ? "–" : v.toLocaleString());
const dayText = (day: string) => clockDay(`${day}T00:00:00Z`, { month: "short", day: "numeric" }, "UTC");

export function shownRows(rows: ChannelRow[], measure: Measure, site: string | null): ChannelRow[] {
  if (measure === "visitors") return rows.filter((r) => r.visitors !== null);
  return rows.filter((r) => IMPRESSION_CHANNELS.includes(r.id) && !(r.id === "youtube" && site !== null));
}

const Swatch = ({ fill }: { fill: string }) => <span className="ch-swatch" style={{ background: fill }} />;

const GAP = 0.7;
const RADIUS = 78;

export function Donut({
  rows,
  measure,
  hot,
  setHot,
  picked,
  pick,
}: {
  rows: ChannelRow[];
  measure: Measure;
  hot: ChannelId | null;
  setHot: (id: ChannelId | null) => void;
  picked: ChannelId | null;
  pick: (id: ChannelId) => void;
}) {
  const values = rows.map((r) => ({ id: r.id, value: r[measure] ?? 0 }));
  const total = values.reduce((sum, v) => sum + v.value, 0);
  const lit = rows.find((r) => r.id === hot && r[measure] !== null);
  const fillOf = new Map(rows.map((r) => [r.id, r.fill]));
  const ordered = [...rows].sort((a, b) => (b[measure] ?? -1) - (a[measure] ?? -1));
  return (
    <div className="ch-donut">
      <div className="ch-ring">
        <svg
          viewBox="0 0 200 200"
          role="img"
          aria-label={`${total.toLocaleString()} ${measure} by channel: ${ordered
            .filter((r) => r[measure])
            .map((r) => `${r.label} ${shareText(r[measure] ?? 0, total)}`)
            .join(", ")}.`}
        >
          {total === 0 ? <circle className="ch-empty" cx="100" cy="100" r={RADIUS} /> : null}
          {ringSlices(values, GAP).map((s) => (
            <circle
              key={s.id}
              className={`ch-slice${lit && lit.id !== s.id ? " dim" : ""}`}
              cx="100"
              cy="100"
              r={RADIUS}
              pathLength={100}
              style={{ stroke: fillOf.get(s.id) }}
              strokeDasharray={`${s.length} ${100 - s.length}`}
              strokeDashoffset={-s.start}
              onPointerEnter={() => setHot(s.id)}
              onPointerLeave={() => setHot(null)}
              onClick={() => pick(s.id)}
            />
          ))}
        </svg>
        <span className="ch-middle">
          <strong>{(lit ? (lit[measure] ?? 0) : total).toLocaleString()}</strong>
          <span>{lit ? lit.label : measure}</span>
          {lit ? <span>{shareText(lit[measure] ?? 0, total)}</span> : null}
        </span>
      </div>
      <ul className="ch-list">
        {ordered.map((r) => (
          <li key={r.id}>
            {r[measure] === null ? (
              <span className="ch-item off">
                <Swatch fill={r.fill} />
                <span className="ch-name">{r.label}</span>
                <span>not collected yet</span>
              </span>
            ) : (
              <button
                type="button"
                className="ch-item"
                aria-pressed={picked === r.id}
                onClick={() => pick(r.id)}
                onPointerEnter={() => setHot(r.id)}
                onPointerLeave={() => setHot(null)}
                onFocus={() => setHot(r.id)}
                onBlur={() => setHot(null)}
              >
                <Swatch fill={r.fill} />
                <span className="ch-name">{r.label}</span>
                <span className="ch-share">{shareText(r[measure] ?? 0, total)}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ChannelTable({
  rows,
  picked,
  pick,
}: {
  rows: ChannelRow[];
  picked: ChannelId | null;
  pick: (id: ChannelId) => void;
}) {
  const totals = channelTotals(rows);
  return (
    <div className="wrap">
      <table className="ch-table">
        <thead>
          <tr>
            <th>Channel</th>
            <th className="num">Impressions</th>
            <th className="num">Clicks</th>
            <th className="num">Click-through</th>
            <th className="num">Visitors</th>
            <th className="num">Share of visitors</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <button type="button" className="ch-item" aria-pressed={picked === r.id} onClick={() => pick(r.id)}>
                  <Swatch fill={r.fill} />
                  <span className="ch-name">{r.label}</span>
                </button>
              </td>
              <td className="num mono">{count(r.impressions)}</td>
              <td className="num mono">{count(r.clicks)}</td>
              <td className="num mono">
                {r.clicks === null || r.impressions === null ? "–" : shareText(r.clicks, r.impressions)}
              </td>
              <td className="num mono">{count(r.visitors)}</td>
              <td className="num mono">{r.visitors === null ? "–" : shareText(r.visitors, totals.visitors)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>All measured</th>
            <td className="num mono">{count(totals.impressions)}</td>
            <td className="num mono">{count(totals.clicks)}</td>
            <td className="num mono">{shareText(totals.clicks, totals.seen)}</td>
            <td className="num mono">{count(totals.visitors)}</td>
            <td className="num mono">{totals.visitors ? "100%" : "–"}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function KeyTable({ head, rows, site }: { head: string; rows: Detail[]; site: string | null }) {
  return (
    <div className="wrap">
      <table>
        <thead>
          <tr>
            <th>{head}</th>
            <th className="num">Visitors</th>
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((r) => (
              <tr key={`${r.site}|${r.key}`}>
                <td className="wide">
                  {r.key}
                  {site === null ? <span className="sub ch-on">{r.site}</span> : null}
                </td>
                <td className="num mono">{count(r.visitors)}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={2} className="sub">
                Nothing in this window.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function TermTable({ report, site }: { report: ChannelReport; site: string | null }) {
  const terms = topTerms(report, site);
  return (
    <div className="wrap">
      <table>
        <thead>
          <tr>
            <th>Google search</th>
            <th className="num">Impressions</th>
            <th className="num">Clicks</th>
            <th className="num">Position</th>
          </tr>
        </thead>
        <tbody>
          {terms.length ? (
            terms.map((t) => (
              <tr key={`${t.site}|${t.key}`}>
                <td className="wide">
                  {t.key}
                  {site === null ? <span className="sub ch-on">{t.site}</span> : null}
                </td>
                <td className="num mono">{count(t.impressions)}</td>
                <td className="num mono">{count(t.clicks)}</td>
                <td className="num mono">{t.position === null ? "–" : t.position.toFixed(1)}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={4} className="sub">
                Nothing in this window.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function ChannelDetail({
  report,
  id,
  site,
  close,
}: {
  report: ChannelReport;
  id: ChannelId;
  site: string | null;
  close: () => void;
}) {
  const channel = CHANNELS.find((c) => c.id === id);
  if (!channel) return null;
  return (
    <div className="ch-detail">
      <div className="ch-detail-head">
        <Swatch fill={channel.fill} />
        <h3>{channel.label}</h3>
        <button type="button" className="btn ghost" onClick={close}>
          Close
        </button>
      </div>
      {id === "google-ai" ? (
        <p className="sub an-note">
          Google does not say which searches these were, and counts their visitors with the rest of Google search.
        </p>
      ) : (
        <div className="ch-tables">
          <KeyTable head="First page seen" rows={topKeys(report.pages, id, site)} site={site} />
          {id === "google" ? <TermTable report={report} site={site} /> : null}
          {id !== "google" && id !== "direct" ? (
            <KeyTable head="Came from" rows={topKeys(report.referrers, id, site)} site={site} />
          ) : null}
        </div>
      )}
      {id === "google" ? (
        <p className="sub an-note">
          Google leaves rare searches out of this list, so it adds up to less than the total.
        </p>
      ) : null}
    </div>
  );
}

export function ChannelsView({
  report,
  site,
  table,
  direct,
}: {
  report: ChannelReport;
  site: string | null;
  table: boolean;
  direct: boolean;
}) {
  const [hot, setHot] = useState<ChannelId | null>(null);
  const [picked, setPicked] = useState<ChannelId | null>(null);
  const pick = (id: ChannelId) => setPicked((was) => (was === id ? null : id));
  const rows = channelRows(report, site).filter((r) => direct || r.id !== "direct");
  const through = throughDay(report, "google");
  const open = picked !== null && rows.some((r) => r.id === picked) ? picked : null;
  return (
    <>
      {table ? (
        <ChannelTable rows={rows} picked={open} pick={pick} />
      ) : (
        <div className="ch-donuts">
          {(["impressions", "visitors"] as const).map((measure) => (
            <Donut
              key={measure}
              rows={shownRows(rows, measure, site)}
              measure={measure}
              hot={hot}
              setHot={setHot}
              picked={open}
              pick={pick}
            />
          ))}
        </div>
      )}
      {open ? <ChannelDetail report={report} id={open} site={site} close={() => setPicked(null)} /> : null}
      <p className="sub an-note">
        {through && through < report.to
          ? `Google's counts run to ${dayText(through)}; it reports about two days late. `
          : ""}
        {site === null ? "" : "YouTube counts the whole channel, so it is not split by site. "}
        ChatGPT and the other AI apps never say how often they showed us.
      </p>
    </>
  );
}

const SPANS: [WindowDays, string][] = [
  [7, "7 days"],
  [28, "28 days"],
  [91, "3 mos"],
];

export function ChannelsPanel() {
  const [days, setDays] = useState<WindowDays>(91);
  const [site, setSite] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const [direct, setDirect] = useState(true);
  const { data, error } = useApi<Analytics>(`/api/analytics?days=${days}`, READ_INTERVALS.analytics);
  const report = data?.channels;
  const failed = error ? [String(error.message ?? error)] : (report?.errors ?? []);
  const empty = report && !report.days.length && !report.visitors.length;
  if (empty && !failed.length) return null;
  return (
    <section className="panel ch-panel">
      <PanelHead icon="split" title="Channels">
        <div className="tools channels-tools">
          <select
            className="settings-select channels-settings-select"
            aria-label="Site"
            value={site ?? ""}
            onChange={(e) => setSite(e.target.value || null)}
          >
            <option value="">All sites</option>
            {(report ? channelSites(report) : site ? [site] : []).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <div className="seg">
            {SPANS.map(([span, label]) => (
              <button key={span} type="button" aria-pressed={days === span} onClick={() => setDays(span)}>
                {label}
              </button>
            ))}
          </div>
          <div className="seg">
            <button type="button" aria-pressed={!direct} onClick={() => setDirect(!direct)}>
              Hide direct
            </button>
          </div>
          <div className="seg">
            {[false, true].map((t) => (
              <button key={String(t)} type="button" aria-pressed={table === t} onClick={() => setTable(t)}>
                {t ? "Table" : "Chart"}
              </button>
            ))}
          </div>
        </div>
      </PanelHead>
      {failed.length ? (
        <p className="sub an-note" role="alert">
          <Icon name="alert" /> Could not read the channels: {failed.join("; ")}
        </p>
      ) : null}
      {report && !empty ? (
        <ChannelsView report={report} site={site} table={table} direct={direct} />
      ) : failed.length ? null : (
        <div className="ch-donuts skel-card" aria-busy="true">
          <span className="skel channels-skel" />
          <span className="skel channels-skel" />
        </div>
      )}
    </section>
  );
}
