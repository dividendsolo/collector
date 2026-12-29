"use client";

import { clockDay, dateTime } from "@/lib/clock";
import { calendarDay } from "@/lib/format";
import type { Vendors } from "@/lib/server/vendors";
import { vendorOrder } from "@/lib/vendors";
import { formatMoney } from "./analytics";
import { useApi, useLive } from "./data";
import { GraphqlLimit, JogLimits, LimitStat } from "./limits";
import { SetUpNote } from "./setup";
import { BlurToggle, Icon, Money, PanelHead, SkelItems } from "./ui";

const VENDOR_PILL: Record<string, [string, string]> = {
  critical: ["failed", "Critical outage"],
  major: ["failed", "Major outage"],
  minor: ["warning", "Minor incident"],
  ok: ["ok", "Operational"],
};

export const useVendors = () => {
  const { data } = useApi<Vendors>("/api/vendors");
  return data ? (vendorOrder(data.vendors) as any[]) : null;
};

function incidentWhen(i: any): string {
  const day = (iso?: string) =>
    iso && !Number.isNaN(Date.parse(iso)) ? dateTime(iso, { month: "short", day: "numeric", year: "numeric" }) : null;
  const parts: string[] = [];
  const opened = day(i.opened);
  if (opened) parts.push(`opened ${opened}`);
  const updated = day(i.updated);
  if (updated) parts.push(`last update ${updated}`);
  if (i.stale) {
    const days = Math.floor((Date.now() - Date.parse(i.updated || i.opened)) / 864e5);
    parts.push(`no update in ${days} ${days === 1 ? "day" : "days"}`);
  }
  if (i.where?.length) parts.push(i.where.join(" · "));
  return parts.join(" · ");
}

function GithubLimit() {
  const { state } = useLive();
  const g = state?.github;
  const jog = <JogLimits j={state?.jog} />;
  if (!g) return <div className="stats">{jog}</div>;
  if (g.error)
    return (
      <div className="stats">
        <div className="alert error">
          <Icon name="alert" />
          <span>{g.error}</span>
        </div>
        <GraphqlLimit g={g} />
        {jog}
      </div>
    );
  return (
    <div className="stats">
      <GraphqlLimit g={g} />
      <LimitStat label="REST" x={g.core} />
      <ActionsMinutes a={g.actions} />
      {jog}
    </div>
  );
}

function ActionsMinutes({ a }: { a?: any }) {
  if (!a) return null;
  if (a.error)
    return (
      <div className="stat">
        <span className="label">Actions minutes</span>
        <span className="sub pages-sub">Could not read: {a.error}</span>
      </div>
    );
  const pct = Math.min(100, Math.round((a.used / a.limit) * 100));
  const reset = clockDay(a.reset * 1000);
  return (
    <div className="stat">
      <span className="label">Actions minutes (this month)</span>
      <span className="value">
        {a.used.toLocaleString()}{" "}
        <small>
          of {a.limit.toLocaleString()} included · resets {reset}
        </small>
      </span>
      <div className={`bar ${pct >= 90 ? "low" : ""}`}>
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function XUsage({ x }: { x: any }) {
  if (x.error)
    return (
      <div className="stats">
        <div className="alert error">
          <Icon name="alert" />
          <span>{x.error}</span>
        </div>
      </div>
    );
  const pct = x.limit ? Math.round((x.used / x.limit) * 100) : 0;
  const now = new Date();
  const reset = new Date(now.getFullYear(), now.getMonth() + (now.getDate() >= x.reset_day ? 1 : 0), x.reset_day);
  const c = x.credits || {};
  const usd = (n: number) => <Money>{formatMoney(Math.round(+n * 100), "usd")}</Money>;
  return (
    <div className="stats">
      {c.total == null ? null : (
        <div className="stat">
          <span className="label">Credits left</span>
          <span className={`value${c.total < 5 ? " stuck pages-stuck" : ""}`}>
            {usd(c.total)}{" "}
            <small>
              {usd(c.prepaid || 0)} prepaid + {usd(c.free || 0)} free
              {c.free_expires
                ? ` (expires ${calendarDay(c.free_expires, { month: "short", day: "numeric", year: "numeric" })})`
                : ""}
            </small>
          </span>
        </div>
      )}
      <div className="stat">
        <span className="label">Posts read this month</span>
        <span className="value">
          <Money>{x.used.toLocaleString()}</Money>{" "}
          <small>
            of <Money>{x.limit.toLocaleString()}</Money> · resets {calendarDay(reset)}
          </small>
        </span>
        <div className={`bar ${pct > 90 ? "low" : ""}`}>
          <span style={{ width: `${Math.max(pct, x.used ? 1 : 0)}%` }} />
        </div>
      </div>
    </div>
  );
}

export function ApisPage() {
  const list = useVendors();
  const { state } = useLive();
  return (
    <div className="page">
      <section className="panel">
        <PanelHead icon="server" title="Vendor status">
          <span className="count">{list?.length ?? 0}</span>
          <span className="sub pages-sub" style={{ marginLeft: 8 }}>
            from each vendor&apos;s status page, checked every 5 minutes
          </span>
        </PanelHead>
        <ul className="health">
          {!list ? (
            <SkelItems n={8} />
          ) : list.length ? (
            list.map((v) => {
              const pill = VENDOR_PILL[v.state];
              return (
                <li key={v.name}>
                  <div>
                    <div className="name">
                      {v.name}
                      {v.criticality ? (
                        <>
                          {" "}
                          <span className="pill pages-pill">{v.criticality}</span>
                        </>
                      ) : null}
                    </div>
                    <div className="sub pages-sub">
                      <a href={v.url} target="_blank" rel="noopener">
                        {v.url.replace(/^https?:\/\//, "")}
                      </a>
                    </div>
                    {v.incidents.map((i: any, k: number) => {
                      const when = incidentWhen(i);
                      return (
                        <div key={k}>
                          <div className="sub pages-sub">
                            <a href={i.url} target="_blank" rel="noopener">
                              {i.name}
                            </a>{" "}
                            · {i.impact}
                          </div>
                          {when ? (
                            <div className="sub pages-sub">
                              {i.stale ? <span className="pill pages-pill warning">Stale</span> : null} {when}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                  <div className="right">
                    {pill ? (
                      <span className={`pill pages-pill ${pill[0]}`}>
                        <span className="dot pages-dot" />
                        {pill[1]}
                      </span>
                    ) : (
                      <span className="sub pages-sub">No status feed</span>
                    )}
                  </div>
                </li>
              );
            })
          ) : (
            <li>
              <div className="sub pages-sub">
                <SetUpNote text="No status pages watched yet." id="vendors" what="the status pages" />
              </div>
            </li>
          )}
        </ul>
      </section>
      <section className="panel" id="github-limit">
        <PanelHead icon="gauge" title="GitHub limits" />
        <GithubLimit />
      </section>
      {state?.x ? (
        <section className="panel" id="x-limit">
          <PanelHead icon="gauge" title="X API usage">
            <span className="sub pages-sub">developer.x.com, the X wire</span>
            <div className="tools pages-tools">
              <BlurToggle />
            </div>
          </PanelHead>
          <XUsage x={state.x} />
        </section>
      ) : null}
    </div>
  );
}
