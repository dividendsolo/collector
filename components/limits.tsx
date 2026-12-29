"use client";

import type { ReactNode } from "react";
import { clockDay, clockTime } from "@/lib/clock";
import { clearsText } from "@/lib/github-limit";
import { formatMoney } from "./analytics";
import { useLive } from "./data";
import { SetUpNote } from "./setup";
import { PanelHead } from "./ui";

export interface LimitsPanelProps {
  state: any | null;
}

const clock = (s: number) => clockTime(s * 1000, { hour: "2-digit", minute: "2-digit" });

export function LimitStat({
  label,
  x,
  note,
}: {
  label: string;
  x?: { used: number; limit: number; reset: number };
  note?: ReactNode;
}) {
  if (!x && !note) return null;
  const reset = x ? clock(x.reset) : null;
  const pct = x ? Math.min(100, Math.round((x.used / x.limit) * 100)) : 0;
  return (
    <div className="stat">
      <span className="label">{label}</span>
      {x ? (
        <>
          <span className="value">
            {x.used.toLocaleString()}{" "}
            <small>
              of {x.limit.toLocaleString()} used · resets {reset}
            </small>
          </span>
          <div className={`bar ${x.used >= x.limit * 0.9 ? "low" : ""}`}>
            <span style={{ width: `${pct}%` }} />
          </div>
        </>
      ) : null}
      {note ? <span className="sub pages-sub">{note}</span> : null}
    </div>
  );
}

export function GraphqlLimit({ g }: { g?: any }) {
  if (!g) return null;
  const refusal = g.refusal || null;
  const minute = refusal?.limit === "minute" ? refusal : null;
  if (refusal?.limit === "hourly")
    return (
      <div className="stat">
        <span className="label">Hourly (board reads)</span>
        <span className="value">
          Hourly limit reached {g.graphql ? <small>· resets {clock(g.graphql.reset)}</small> : null}
        </span>
      </div>
    );
  const note = minute
    ? `Too many calls in one minute · refused ${clock(minute.at)} · ${clearsText(minute.retryAfter)}`
    : null;
  return <LimitStat label="Hourly (board reads)" x={g.graphql} note={note} />;
}

export function JogMinutes({ j }: { j?: any }) {
  if (!j) return null;
  if (j.unset)
    return (
      <div className="stat">
        <span className="label">Jog minutes</span>
        <span className="sub pages-sub">
          <SetUpNote text="No Jog token yet." id="service-jog" what="Jog" />
        </span>
      </div>
    );
  if (j.error)
    return (
      <div className="stat">
        <span className="label">Jog minutes</span>
        <span className="sub pages-sub">Could not read: {j.error}</span>
      </div>
    );
  const pct = Math.min(100, Math.round((j.used / j.limit) * 100));
  const reset = clockDay(j.reset * 1000);
  return (
    <div className="stat">
      <span className="label">Jog minutes (this month)</span>
      <span className="value">
        {j.used.toLocaleString()}{" "}
        <small>
          of {j.limit.toLocaleString()} free · resets {reset}
        </small>
      </span>
      <div className={`bar ${pct >= 90 ? "low" : ""}`}>
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function JogCredits({ j }: { j?: any }) {
  const c = j?.credit;
  if (!c) return null;
  const pct = Math.min(100, Math.round((c.used / c.size) * 100));
  return (
    <div className="stat">
      <span className="label">Jog credits</span>
      <span className="value">
        {formatMoney(Math.round(c.used * 100), "usd")}{" "}
        <small>
          used of {formatMoney(Math.round(c.size * 100), "usd")} · about {formatMoney(Math.round(c.left * 100), "usd")}{" "}
          left
        </small>
      </span>
      <div className={`bar ${pct >= 90 ? "low" : ""}`}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <span className="sub pages-sub">The amount is the JOG_TOPUP_USD setting, not a Jog balance.</span>
      {c.missingBefore ? (
        <span className="sub pages-sub">
          Runs before {clockDay(c.missingBefore * 1000, { month: "short", day: "numeric", year: "numeric" })} are not
          counted: Jog keeps 30 days, and Collector stores runs only from its first read.
        </span>
      ) : null}
    </div>
  );
}

export function JogLimits({ j }: { j?: any }) {
  return (
    <>
      <JogMinutes j={j} />
      <JogCredits j={j} />
    </>
  );
}

export function LimitsPanelView({ state }: LimitsPanelProps) {
  const g = state?.github;
  return (
    <section className="panel">
      <PanelHead icon="activity" title="Jog and GitHub limits">
        <a className="more pages-more" href="#/apis">
          All APIs &rarr;
        </a>
      </PanelHead>
      <div className="stats">
        {state ? <JogLimits j={state.jog} /> : <div className="note sub">Reading Jog&hellip;</div>}
        <GraphqlLimit g={g} />
        {g?.error && !g.refusal ? (
          <div className="stat">
            <span className="label">Hourly (board reads)</span>
            <span className="sub pages-sub">Could not read: {g.error}</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function LimitsPanel() {
  const { state } = useLive();
  return <LimitsPanelView state={state} />;
}
