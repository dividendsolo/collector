"use client";

import { Fragment, type ReactNode } from "react";
import type { WorkStats } from "@/lib/server/workstats";
import { useApi, useLive } from "./data";
import { PanelHead, SkelStat } from "./ui";

const Stat = ({ label, value, sub, href }: { label: string; value: string; sub?: ReactNode; href?: string }) => {
  const inner = (
    <>
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      {sub ? <span className="sub">{sub}</span> : null}
    </>
  );
  return href ? (
    <a className="stat" href={href}>
      {inner}
    </a>
  ) : (
    <div className="stat">{inner}</div>
  );
};

export interface WorkPanelProps {
  stats: any | null;
  open?: number | null;
}

export function WorkPanelView({ stats, open }: WorkPanelProps) {
  const d = stats;
  const num = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString());
  const deployed = (d?.deploys || []).reduce((n: number, x: any) => n + x.n, 0);
  return (
    <section className="panel">
      <PanelHead icon="list" title="Work">
        <div className="tools">
          <a className="btn" href="#/week">
            Week in code
          </a>
          <a className="more" href="#/work">
            All cards &rarr;
          </a>
        </div>
      </PanelHead>
      {d?.error ? (
        <p className="sub an-note" role="alert">
          {d.error}
        </p>
      ) : (
        <div className="stats" id="work-stats">
          {!d ? (
            [0, 1, 2, 3, 4].map((i) => <SkelStat key={i} />)
          ) : (
            <>
              <Stat label="Open cards" value={num(open)} href="#/history/opened" />
              <Stat
                label="Closed today"
                value={num(d.closed_today)}
                sub={`${num(d.closed_30d)} in 30 days`}
                href="#/history/closed"
              />
              <Stat
                label="PRs merged today"
                value={num(d.merged_today)}
                sub={`${num(d.merged_30d)} in 30 days`}
                href="#/history/merged"
              />
              <Stat label="Pushed to main today" value={num(d.pushed_today)} sub={`${num(d.pushed_30d)} in 30 days`} />
              <Stat
                label="Deploys today"
                value={num(deployed)}
                href="#/history/deploys"
                sub={
                  (d.deploys || []).length
                    ? (d.deploys || []).map((x: any, i: number) => (
                        <Fragment key={x.repo}>
                          {i ? " · " : ""}
                          <span>
                            {x.repo} {x.n}
                          </span>
                        </Fragment>
                      ))
                    : null
                }
              />
            </>
          )}
        </div>
      )}
    </section>
  );
}

export function WorkPanel() {
  const { data: d } = useApi<WorkStats>("/api/work-stats");
  const { board } = useLive();
  const open = board?.work?.loaded ? board.work.cards.length : d?.open;
  return <WorkPanelView stats={d ?? null} open={open} />;
}
