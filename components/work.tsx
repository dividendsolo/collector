"use client";

import { type Focus, focusCaption, focusCards, focusEmptyText } from "@/lib/focus";
import { calendarDay, daysAgo, prio } from "@/lib/format";
import { byKind, kindClass } from "@/lib/kinds";
import type { WorkStats } from "@/lib/server/workstats";
import { statusPill } from "@/lib/status-colors";
import { FindCard } from "./card-search";
import { useApi, useLive } from "./data";
import { FocusControl } from "./focus";
import { KindFilter, useKindFilter } from "./kind-filter";
import { RepoCard } from "./repo-mark";
import { PanelHead, PriorityPill, SkelRows } from "./ui";

const LEVEL: Record<string, number> = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

function HeatMap() {
  const { data: d } = useApi<WorkStats>("/api/work-stats");
  const c = d?.contributions;
  if (d && !c) return null;
  const months: string[] = c
    ? c.weeks.map((w: any, k: number) => {
        const first = new Date(`${w[0][0]}T12:00`);
        const prev = k ? new Date(`${c.weeks[k - 1][0][0]}T12:00`) : null;
        return prev && first.getMonth() !== prev.getMonth() ? calendarDay(first, { month: "short" }) : "";
      })
    : [];
  return (
    <section className="panel">
      <PanelHead icon="activity" title="GitHub contributions">
        <span className="sub pages-sub">{c ? `${c.total.toLocaleString()} in the last year` : ""}</span>
        <a className="more pages-more" href="https://github.com" target="_blank" rel="noopener">
          GitHub &rarr;
        </a>
      </PanelHead>
      <div className="heat" style={c ? ({ "--weeks": c.weeks.length } as React.CSSProperties) : undefined}>
        {c ? (
          <>
            <div className="months">
              {months.map((m, i) => (
                <span key={i}>{m}</span>
              ))}
            </div>
            <div className="grid">
              {c.weeks.map((w: any[], k: number) => (
                <WeekCells key={k} w={w} pad={k ? 0 : new Date(`${w[0][0]}T12:00`).getDay()} />
              ))}
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}

const WeekCells = ({ w, pad }: { w: any[]; pad: number }) => (
  <>
    {Array.from({ length: pad }, (_, i) => (
      <i key={`p${i}`} style={{ visibility: "hidden" }} />
    ))}
    {w.map(([day, n, l]: [string, number, string]) => (
      <i key={day} data-l={LEVEL[l] || 0} title={`${n} ${n === 1 ? "contribution" : "contributions"} on ${day}`} />
    ))}
  </>
);

export function WorkPage() {
  const { board } = useLive();
  const d = board?.work;
  const lanes = d?.lanes ?? [];
  const rank = (t: any) => prio(t.priority) * 100 + lanes.indexOf(t.lane);
  const all: any[] = d?.loaded
    ? [...d.cards].sort((a, b) => rank(a) - rank(b) || (a.created || "").localeCompare(b.created || ""))
    : [];
  const { data: focus } = useApi<Focus>("/api/focus");
  const focused = focusCards(all, focus);
  const [kind, setKind] = useKindFilter();
  const cards = byKind(focused.shown, kind);
  return (
    <div className="page">
      <HeatMap />
      <FindCard />
      <FocusControl />
      <section className="panel">
        <PanelHead icon="list" title="Open cards">
          <span className="count">{cards.length}</span>
          <span className="sub pages-sub">
            {d?.error
              ? `Some statuses did not load: ${d.error}`
              : focused.active
                ? focusCaption(focused.label, focused.outside.length)
                : "every open card, by status"}
          </span>
          <div className="tools pages-tools">
            <KindFilter cards={focused.shown} kind={kind} setKind={setKind} />
          </div>
        </PanelHead>
        <div className="wrap pages-wrap">
          <table>
            <thead>
              <tr>
                <th>Card</th>
                <th>Title</th>
                <th>Status</th>
                <th>Priority</th>
                <th>Labels</th>
                <th className="num">Opened</th>
              </tr>
            </thead>
            <tbody>
              {!d?.loaded ? (
                <SkelRows n={8} cols={6} />
              ) : cards.length ? (
                cards.map((t) => (
                  <tr key={t.url} className={kindClass(t.kind)}>
                    <td className="mono">
                      <RepoCard repo={t.repo} number={t.number} />
                    </td>
                    <td className="wide">{t.title}</td>
                    <td>
                      <span className={`pill pages-pill ${statusPill(t.lane)}`}>{t.lane}</span>
                    </td>
                    <td>
                      <PriorityPill priority={t.priority} />
                    </td>
                    <td className="sub pages-sub">{(t.labels || []).join(", ") || "—"}</td>
                    <td className="num">{daysAgo(t.created)}</td>
                  </tr>
                ))
              ) : focused.active && !focused.shown.length ? (
                <tr>
                  <td colSpan={6} className="sub pages-sub">
                    {focusEmptyText(focused.label, focused.outside.length)}
                  </td>
                </tr>
              ) : (
                <tr>
                  <td colSpan={6} className="sub pages-sub">
                    No open cards.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
