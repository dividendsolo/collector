"use client";

import { type ReactNode, useState } from "react";
import { clockTime } from "@/lib/clock";
import { bucketLabel, bucketTick, changeText, PERIOD_TITLE, PERIOD_WINDOW, PERIODS, type Period } from "@/lib/history";
import type { ClosedRow } from "@/lib/work";
import { useApi } from "./data";
import { Count, type IconName, PanelHead, SkelRows } from "./ui";

interface HistoryBucket {
  key: string;
  count: number;
}

interface HistoryRepoCount {
  repo: string;
  n: number;
}

interface HistoryData {
  kind: string;
  at: number;
  owners: string[];
  buckets: Record<Period, HistoryBucket[]>;
  repos: Record<Period, HistoryRepoCount[]> | null;
  note: string | null;
  error: string | null;
}

export interface HistoryPageInfo {
  title: string;
  icon: IconName;
  note: string;
  noun: string;
  under?: () => ReactNode;
}

export const HISTORY_PAGES: Record<string, HistoryPageInfo> = {
  opened: {
    title: "Cards opened",
    icon: "list",
    note: "GitHub issues opened, across every project repo and every board card.",
    noun: "opened",
  },
  closed: {
    title: "Cards closed",
    icon: "check",
    note: "GitHub issues closed as completed, across every project repo and every board card.",
    noun: "closed",
    under: ClosedToday,
  },
  merged: {
    title: "PRs merged",
    icon: "split",
    note: "Pull requests merged, across every project repo and every board card.",
    noun: "merged",
  },
  deploys: {
    title: "Deploys",
    icon: "server",
    note: "Production deploys across every project repo, from GitHub and from the deploys the machines record. One commit counts once.",
    noun: "deployed",
  },
};

export const historyPage = (kind: string | null | undefined): HistoryPageInfo | undefined =>
  kind && Object.hasOwn(HISTORY_PAGES, kind) ? HISTORY_PAGES[kind] : undefined;

export const historyTitle = (kind: string | null | undefined) => historyPage(kind)?.title ?? "History";

export function HistoryChart({ period, buckets, noun }: { period: Period; buckets: HistoryBucket[]; noun: string }) {
  const peak = Math.max(0, ...buckets.map((b) => b.count));
  const max = Math.max(1, peak);
  const slot = 720 / Math.max(1, buckets.length);
  const w = Math.max(2, slot * 0.62);
  const h = (v: number) => (v / max) * 150;
  const step = Math.ceil(buckets.length / 7);
  const total = buckets.reduce((n, b) => n + b.count, 0);
  return (
    <figure className="an-chart">
      <figcaption>
        <span className="sub">{PERIOD_WINDOW[period]}</span>
        <span className="sub">peak {peak.toLocaleString()}</span>
        <span className="sub">{total.toLocaleString()} in all</span>
      </figcaption>
      <svg
        viewBox="0 0 720 160"
        role="img"
        aria-label={`${PERIOD_TITLE[period]}: ${total.toLocaleString()} ${noun} over ${buckets.length} periods, peak ${peak.toLocaleString()}.`}
      >
        {buckets.map((b, i) => (
          <rect
            key={b.key}
            className="an-bar"
            x={i * slot + (slot - w) / 2}
            y={160 - h(b.count)}
            width={w}
            height={Math.max(2, h(b.count))}
          >
            <title>{`${bucketLabel(period, b.key)}: ${b.count.toLocaleString()}`}</title>
          </rect>
        ))}
      </svg>
      <div className="an-days" style={{ gridTemplateColumns: `repeat(${buckets.length}, 1fr)` }}>
        {buckets.map((b, i) => (
          <span key={b.key}>{(buckets.length - 1 - i) % step === 0 ? bucketTick(period, b.key) : ""}</span>
        ))}
      </div>
    </figure>
  );
}

export function HistoryPage({ kind }: { kind: string }) {
  const page = historyPage(kind);
  if (!page) return null;
  return (
    <div className="page">
      <HistoryPanel page={page} kind={kind} />
      {page.under ? page.under() : null}
    </div>
  );
}

function HistoryPanel({ page, kind }: { page: HistoryPageInfo; kind: string }) {
  const [period, setPeriod] = useState<Period>("days");
  const { data } = useApi<HistoryData>(`/api/history?kind=${encodeURIComponent(kind)}`);
  const buckets = data?.buckets[period] || [];
  const repos = data?.repos?.[period] || [];
  return (
    <section className="panel">
      <PanelHead icon={page.icon} title={page.title}>
        <div className="tools">
          <div className="seg">
            {PERIODS.map((p) => (
              <button key={p} type="button" aria-pressed={p === period} onClick={() => setPeriod(p)}>
                {PERIOD_TITLE[p]}
              </button>
            ))}
          </div>
        </div>
      </PanelHead>
      <p className="sub an-note">{page.note}</p>
      {!data ? (
        <figure className="an-chart">
          <div className="skel" style={{ height: 160 }} />
        </figure>
      ) : data.error ? (
        <p className="sub an-note" role="alert">
          Could not read the counts: {data.error}
        </p>
      ) : (
        <>
          <HistoryChart period={period} buckets={buckets} noun={page.noun} />
          <p className="sub an-note">
            {changeText(
              period,
              buckets.map((b) => b.count),
            )}
          </p>
          {repos.length ? (
            <table>
              <thead>
                <tr>
                  <th>Repo</th>
                  <th className="num">Deploys</th>
                </tr>
              </thead>
              <tbody>
                {repos.map((r) => (
                  <tr key={r.repo}>
                    <td>{r.repo}</td>
                    <td className="num mono">{r.n.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {data.note ? <p className="sub an-note">{data.note}</p> : null}
        </>
      )}
    </section>
  );
}

function ClosedToday() {
  const { data } = useApi<{ closed_today?: number | null; closed_today_cards?: ClosedRow[] }>("/api/work-stats");
  const cards = data?.closed_today_cards || [];
  const time = (iso: string) => clockTime(iso);
  return (
    <section className="panel">
      <PanelHead icon="check">
        <Count n={data?.closed_today ?? cards.length} />
        <span className="sub">closed today</span>
        <div className="tools">
          <a className="more" href="#/work">
            All open cards &rarr;
          </a>
        </div>
      </PanelHead>
      <div className="wrap">
        <table>
          <thead>
            <tr>
              <th>Repo</th>
              <th>Card</th>
              <th>Title</th>
              <th className="num">Closed</th>
            </tr>
          </thead>
          <tbody>
            {!data ? (
              <SkelRows n={8} cols={4} />
            ) : cards.length ? (
              cards.map((c) => (
                <tr key={c.url}>
                  <td>{c.repo.split("/").pop()}</td>
                  <td className="mono">
                    <a
                      className="plain card-tip"
                      href={c.url}
                      target="_blank"
                      rel="noopener"
                      data-repo={c.repo.split("/").pop()}
                      data-card={c.number}
                    >
                      #{c.number}
                    </a>
                  </td>
                  <td className="wide">{c.title}</td>
                  <td className="num mono">{time(c.closed_at)}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={4} className="sub">
                  No card closed today yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
