"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { clockDay, clockTime, dateTime } from "@/lib/clock";
import { type Focus, focusCaption, focusCards, focusEmptyText } from "@/lib/focus";
import { calendarDay, daysAgo, money, monthly, prio } from "@/lib/format";
import { clearsText } from "@/lib/github-limit";
import { byKind, kindClass } from "@/lib/kinds";
import { webUrl } from "@/lib/links";
import {
  BUDGET_LABELS,
  BUDGET_RANGES,
  CHECK_QUESTIONS,
  type Check,
  checkBadge,
  checkTone,
  DECIDER_LABELS,
  DECIDERS,
  WORK_KINDS,
  WORK_LABELS,
} from "@/lib/proposal-checks";
import { type Decision, decisionEdit } from "@/lib/proposal-decision";
import { mailOf, mailtoHref } from "@/lib/proposal-email";
import { LETTER_MAX, letterFor, senderName } from "@/lib/proposal-letter";
import { finished, type ProposalWork, workText } from "@/lib/proposal-work";
import { PROPOSAL_STATUSES, type Proposal, type ProposalStatus, proposalRowId } from "@/lib/proposals";
import type { Domains } from "@/lib/server/domains";
import type { ProposalsRead } from "@/lib/server/proposals";
import type { Vendors } from "@/lib/server/vendors";
import type { WorkStats } from "@/lib/server/workstats";
import { statusPill } from "@/lib/status-colors";
import { vendorOrder } from "@/lib/vendors";
import { AiPanels } from "./ai";
import { formatMoney } from "./analytics";
import { FindCard } from "./card-search";
import { useApi, useLive } from "./data";
import { FocusControl } from "./focus";
import { KindFilter, useKindFilter } from "./kind-filter";
import { RepoCard } from "./repo-mark";
import { SetUpNote } from "./setup";
import { useSide } from "./side";
import { BlurToggle, Count, Icon, Money, PanelHead, PriorityPill, SkelItems, SkelRows } from "./ui";

function DaysCell({ days, warnAt, failAt }: { days: number | null; warnAt: number; failAt: number }) {
  if (days == null) return <span className="sub pages-sub">—</span>;
  const cls = days <= failAt ? "failed" : days <= warnAt ? "warning" : "";
  return cls ? <span className={`pill pages-pill ${cls}`}>{days}</span> : days;
}

export function DomainsPage() {
  const { data: d } = useApi<Domains>("/api/domains");
  const list: any[] = d ? [...d.domains].sort((a, b) => (a.days ?? 1e9) - (b.days ?? 1e9)) : [];
  const cf = d?.cloudflare;
  const needs = list.some((x) => x.registered && x.renew_source === "Cloudflare");
  const showKeys = d && needs && !(cf?.present && !cf?.error);
  const [cls, word] = cf?.error ? ["failed", "Refused"] : cf?.present ? ["ok", "Added"] : ["warning", "Missing"];
  return (
    <div className="page">
      <section className="panel">
        <PanelHead icon="globe">
          <span className="count">{list.length}</span>
          <span className="sub pages-sub">from the public registry (RDAP or whois), checked every 12 hours</span>
        </PanelHead>
        <div className="wrap pages-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Registrar</th>
                <th>Registered</th>
                <th>Expires</th>
                <th className="num">Days left</th>
                <th>Auto-renew</th>
                <th>HTTPS certificate</th>
                <th className="num">Days left</th>
              </tr>
            </thead>
            <tbody>
              {!d ? (
                <SkelRows n={4} cols={8} />
              ) : list.length ? (
                list.map((x) =>
                  x.registered ? (
                    <tr key={x.name}>
                      <td>
                        <a className="plain mono" href={`https://${x.name}`} target="_blank" rel="noopener">
                          {x.name}
                        </a>
                      </td>
                      <td>{x.registrar || "—"}</td>
                      <td className="mono">{x.since || "—"}</td>
                      <td className="mono">{x.expires}</td>
                      <td className="num mono">
                        <DaysCell days={x.days} warnAt={30} failAt={7} />
                      </td>
                      <td>
                        {x.auto_renew === true ? (
                          "On"
                        ) : x.auto_renew === false ? (
                          <span className="pill pages-pill warning">Off</span>
                        ) : (
                          <span className="sub pages-sub">—</span>
                        )}
                      </td>
                      <td className="mono">{x.ssl_expires || "—"}</td>
                      <td className="num mono">
                        <DaysCell days={x.ssl_days} warnAt={14} failAt={14} />
                      </td>
                    </tr>
                  ) : (
                    <tr key={x.name}>
                      <td className="mono">{x.name}</td>
                      <td colSpan={7}>
                        {x.error ? (
                          <span className="pill pages-pill warning">{x.error}</span>
                        ) : (
                          <>
                            <span className="pill pages-pill failed">Not registered</span>{" "}
                            <span className="sub pages-sub">anyone can buy it</span>
                          </>
                        )}
                      </td>
                    </tr>
                  ),
                )
              ) : (
                <tr>
                  <td colSpan={8} className="sub pages-sub">
                    No domains yet. Add them to &quot;domains&quot; in config.json.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      {showKeys ? (
        <section className="panel" id="dom-keys">
          <div className="panel-head pages-panel-head">
            <Icon name="globe" />
            <h2>Cloudflare key for auto-renew</h2>
            <span className="sub pages-sub mono">{cf?.key || "CLOUDFLARE_REGISTRAR_TOKEN"}</span>
            <div className="tools pages-tools">
              <span className={`pill pages-pill ${cls}`}>
                <span className="dot pages-dot" />
                {word}
              </span>
            </div>
          </div>
          {cf?.error ? <div className="err">{cf?.error}</div> : null}
          <ol className="steps">
            <li>
              Open{" "}
              <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noopener">
                Cloudflare API tokens
              </a>{" "}
              and click <b>Create Token</b>.
            </li>
            <li>
              At the bottom, next to <b>Create Custom Token</b>, click <b>Get started</b>.
            </li>
            <li>
              Token name: <code>Collector</code>.
            </li>
            <li>
              Permissions: choose <b>Account</b>, then <b>Registrar: Domains</b>, then <b>Read</b>. Click{" "}
              <b>+ Add more</b> and choose <b>Account</b>, then <b>Account Settings</b>, then <b>Read</b>.
            </li>
            <li>
              Account Resources: <b>Include</b>, then your account.
            </li>
            <li>
              Click <b>Continue to summary</b>, then <b>Create Token</b>, and copy the token.
            </li>
            <li>
              Open <code>{d?.env_path || ".env"}</code>, paste the token after{" "}
              <code>{cf?.key || "CLOUDFLARE_REGISTRAR_TOKEN"}=</code> on its own line, and save. Collector reads the
              file at once.
            </li>
          </ol>
        </section>
      ) : null}
    </div>
  );
}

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

const clock = (s: number) => clockTime(s * 1000, { hour: "2-digit", minute: "2-digit" });

function LimitStat({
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

const M = ({ n, cur }: { n: number; cur?: string }) => <Money>{money(n, cur || "USD")}</Money>;

export function SubscriptionsPage() {
  const { state } = useLive();
  const subs: any[] = state?.subscriptions || [];
  const active = subs.filter((x) => (x.status || "active") === "active");
  const totals: Record<string, number> = {};
  for (const x of active) totals[x.currency || "USD"] = (totals[x.currency || "USD"] || 0) + monthly(x);
  const sorted = [...active].sort((a, b) => monthly(b) - monthly(a));
  return (
    <div className="page">
      <AiPanels />
      <section className="panel">
        <PanelHead icon="receipt" title="Subscriptions">
          <span className="count">{active.length}</span>
          <span className="sub pages-sub">from config.json</span>
          <div className="tools pages-tools">
            <BlurToggle />
          </div>
        </PanelHead>
        <div className="wrap pages-wrap">
          <table className="subs">
            <thead>
              <tr>
                <th>Name</th>
                <th>Billing</th>
                <th>Renews</th>
                <th className="num">Charge</th>
                <th className="num">Per month</th>
                <th className="num">Per year</th>
              </tr>
            </thead>
            <tbody>
              {!state ? (
                <SkelRows n={6} cols={6} />
              ) : sorted.length ? (
                sorted.map((x, i) => (
                  <tr key={`${x.name}-${i}`}>
                    <td>{x.name}</td>
                    <td>{x.billing === "annual" ? "Annual" : "Monthly"}</td>
                    <td className="mono">{x.renews || <span className="sub pages-sub">—</span>}</td>
                    <td className="num mono">
                      <M n={x.amount} cur={x.currency} />
                    </td>
                    <td className="num mono">
                      <M n={monthly(x)} cur={x.currency} />
                    </td>
                    <td className="num mono">
                      <M n={monthly(x) * 12} cur={x.currency} />
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6}>
                    <div className="soon">
                      <b>No subscriptions yet.</b>
                      <span>Add them to config.json under &quot;subscriptions&quot;.</span>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              {Object.entries(totals).map(([cur, n]) => (
                <tr className="total" key={cur}>
                  <td>Total{Object.keys(totals).length > 1 ? ` (${cur})` : ""}</td>
                  <td />
                  <td />
                  <td />
                  <td className="num mono">
                    <M n={n} cur={cur} />
                  </td>
                  <td className="num mono">
                    <M n={n * 12} cur={cur} />
                  </td>
                </tr>
              ))}
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}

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

const STATUS_PILL: Record<ProposalStatus, [string, string]> = {
  draft: ["", "Draft"],
  waiting: ["warning", "Waiting"],
  pending: ["warning", "Pending"],
  approved: ["ok", "Approved"],
  rejected: ["failed", "Rejected"],
  signed: ["signed", "Signed"],
};

interface Draft {
  id?: string;
  client: string;
  email: string;
  title: string;
  amount: string;
  currency: string;
  status: ProposalStatus;
  sent_at: string;
  decided_at: string;
  inquiry_at: string;
  notes: string;
  what: string;
  budget: string;
  decides: string;
  live_by: string;
  letter: string;
  repo: string;
  live_url: string;
  stage_url: string;
}

const BLANK: Draft = {
  client: "",
  email: "",
  title: "",
  amount: "",
  currency: "USD",
  status: "draft",
  sent_at: "",
  decided_at: "",
  inquiry_at: "",
  notes: "",
  what: "",
  budget: "",
  decides: "",
  live_by: "",
  letter: "",
  repo: "",
  live_url: "",
  stage_url: "",
};

const asDraft = (p: Proposal): Draft => ({
  id: p.id,
  client: p.client,
  email: p.email || "",
  title: p.title,
  amount: String(p.amount),
  currency: p.currency,
  status: p.status,
  sent_at: p.sent_at || "",
  decided_at: p.decided_at || "",
  inquiry_at: p.inquiry_at || "",
  notes: p.notes,
  what: p.what || "",
  budget: p.budget || "",
  decides: p.decides || "",
  live_by: p.live_by || "",
  letter: p.letter ?? "",
  repo: p.repo ?? "",
  live_url: p.live_url ?? "",
  stage_url: p.stage_url ?? "",
});

export function ProposalForm({
  draft,
  onSaved,
  onCancel,
}: {
  draft: Draft;
  onSaved: (d: any) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState<Draft>(draft);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "start" });
  }, []);
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.value });
  const answer = <T extends string>(value: string, allowed: readonly T[]): T | null =>
    allowed.find((a) => a === value) ?? null;
  const save = async () => {
    setSaving(true);
    setError(null);
    const body = {
      client: f.client,
      email: f.email.trim() || null,
      title: f.title,
      amount: f.amount.trim() === "" ? Number.NaN : Number(f.amount),
      currency: f.currency,
      status: f.status,
      sent_at: f.sent_at || null,
      decided_at: f.decided_at || null,
      inquiry_at: f.inquiry_at || null,
      notes: f.notes,
      what: answer(f.what, WORK_KINDS),
      budget: answer(f.budget, BUDGET_RANGES),
      decides: answer(f.decides, DECIDERS),
      live_by: f.live_by || null,
      letter: f.letter.trim() || null,
      repo: f.repo.trim() || null,
      live_url: f.live_url.trim() || null,
      stage_url: f.stage_url.trim() || null,
    };
    try {
      const r = await fetch("/api/proposals", {
        method: draft.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft.id ? { ...body, id: draft.id } : body),
      });
      const d = await r.json();
      if (!r.ok) {
        setError(d.why || `HTTP ${r.status}`);
        return;
      }
      onSaved(d);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="panel" id="proposal-form" ref={box}>
      <PanelHead icon="brief" title={draft.id ? "Edit proposal" : "Add proposal"} />
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label>
          Client
          <input required maxLength={100} value={f.client} onChange={set("client")} />
        </label>
        <label>
          Client email
          <input type="email" maxLength={200} value={f.email} onChange={set("email")} placeholder="ada@example.com" />
        </label>
        <label>
          Title
          <input required maxLength={100} value={f.title} onChange={set("title")} />
        </label>
        <label>
          Amount
          <input required inputMode="decimal" value={f.amount} onChange={set("amount")} placeholder="5000" />
        </label>
        <label>
          Currency
          <input
            required
            maxLength={3}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={f.currency}
            onChange={set("currency")}
          />
        </label>
        <label>
          Status
          <select value={f.status} onChange={set("status")}>
            {PROPOSAL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_PILL[s][1]}
              </option>
            ))}
          </select>
        </label>
        <label>
          What they want
          <select value={f.what} onChange={set("what")}>
            <option value="">Not stated</option>
            {WORK_KINDS.map((k) => (
              <option key={k} value={k}>
                {WORK_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Budget
          <select value={f.budget} onChange={set("budget")}>
            <option value="">Not stated</option>
            {BUDGET_RANGES.map((b) => (
              <option key={b} value={b}>
                {BUDGET_LABELS[b]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Who decides
          <select value={f.decides} onChange={set("decides")}>
            <option value="">Not stated</option>
            {DECIDERS.map((d) => (
              <option key={d} value={d}>
                {DECIDER_LABELS[d]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Live by
          <input type="date" value={f.live_by} onChange={set("live_by")} />
        </label>
        <label>
          Inquiry received
          <input type="date" value={f.inquiry_at} onChange={set("inquiry_at")} />
        </label>
        <label>
          Sent
          <input type="date" value={f.sent_at} onChange={set("sent_at")} />
        </label>
        <label>
          Decided
          <input type="date" value={f.decided_at} onChange={set("decided_at")} />
        </label>
        <label>
          Repo with the cards
          <input
            maxLength={200}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={f.repo}
            onChange={set("repo")}
            placeholder="acme/website"
          />
        </label>
        <label>
          Production site
          <input
            type="url"
            maxLength={500}
            value={f.live_url}
            onChange={set("live_url")}
            placeholder="https://example.com"
          />
        </label>
        <label>
          Stage site
          <input
            type="url"
            maxLength={500}
            value={f.stage_url}
            onChange={set("stage_url")}
            placeholder="https://stage.example.com"
          />
        </label>
        <label className="wide">
          Notes
          <textarea maxLength={20_000} rows={2} value={f.notes} onChange={set("notes")} />
        </label>
        <label className="wide">
          Proposal email
          <textarea
            className="tall"
            maxLength={LETTER_MAX}
            rows={12}
            value={f.letter}
            onChange={set("letter")}
            placeholder="Draft proposal writes it from the fields above."
          />
        </label>
        {error ? (
          <p className="err wide" role="alert">
            {error}
          </p>
        ) : null}
        <div className="wide actions pages-actions">
          <button className="btn ghost" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn primary" type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save proposal"}
          </button>
        </div>
      </form>
    </section>
  );
}

function ProposalWorkRow({ proposal, work }: { proposal: Proposal; work?: ProposalWork }) {
  const sites = [
    ["Production", webUrl(proposal.live_url)],
    ["Stage", webUrl(proposal.stage_url)],
  ].filter((site): site is [string, string] => Boolean(site[1]));
  if (!work && !sites.length) return null;
  return (
    <div className="proposal-card-meta">
      {work ? (
        <span
          className={finished(work) ? "sub pages-sub proposal-work done pages-done" : "sub pages-sub proposal-work"}
          data-tip={"why" in work ? work.why : (proposal.repo ?? "")}
          data-tip-title={"why" in work ? "Cards not read" : "Cards in"}
        >
          {workText(work)}
        </span>
      ) : null}
      {sites.map(([name, url]) => (
        <a
          className="btn"
          href={url}
          key={name}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${name} site for ${proposal.title}`}
        >
          {name}
        </a>
      ))}
    </div>
  );
}

export function ProposalsPage() {
  const { data, mutate } = useApi<ProposalsRead>("/api/proposals");
  const [form, setForm] = useState<Draft | null>(null);
  const mac = useSide() === "mac";
  const list: Proposal[] = data?.proposals || [];
  const open: { currency: string; total: number }[] = data?.pipeline || [];
  const checksFor = (p: Proposal): Check[] => data?.checks?.[p.id] || [];
  const saved = (d: any) => {
    mutate(d, { revalidate: false });
    setForm(null);
  };
  const remove = async (p: Proposal) => {
    if (!confirm(`Delete "${p.title}" for ${p.client}?`)) return;
    const r = await fetch(`/api/proposals?id=${encodeURIComponent(p.id)}`, { method: "DELETE" });
    const d = await r.json();
    if (r.ok) mutate(d, { revalidate: false });
    else alert(d.why || `HTTP ${r.status}`);
  };
  const send = (p: Proposal) => {
    const letter = p.letter?.trim() ? p.letter : letterFor(p, senderName());
    const mail = mailOf({ client: p.client, title: p.title, letter });
    window.location.href = mailtoHref(p.email || "", mail);
  };
  const decide = async (p: Proposal, decision: Decision) => {
    const said =
      decision === "rejected"
        ? prompt(`Why was "${p.title}" for ${p.client} rejected? Leave it empty to save no reason.`)
        : "";
    if (said === null) return;
    const r = await fetch("/api/proposals", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: p.id, ...decisionEdit(p, decision, said) }),
    });
    const d = await r.json();
    if (r.ok) mutate(d, { revalidate: false });
    else alert(d.why || `HTTP ${r.status}`);
  };
  return (
    <div className="page">
      <section className="panel">
        <PanelHead icon="brief">
          <Count n={list.length} />
          <span className="sub pages-sub">kept in {data?.kept ?? "proposals.json beside config.json"}</span>
          {mac ? (
            <div className="tools pages-tools">
              <button className="btn" type="button" onClick={() => setForm(BLANK)}>
                Add proposal
              </button>
            </div>
          ) : null}
        </PanelHead>
        {data?.why ? (
          <p className="err wide" role="alert">
            {data.why}
          </p>
        ) : null}
        <div className="spend-total">
          {!data ? null : open.length ? (
            open.map((c) => (
              <span className="value" key={c.currency}>
                <Money>{money(c.total, c.currency)}</Money>
                <small>open pipeline in {c.currency}</small>
              </span>
            ))
          ) : (
            <span className="sub pages-sub">Nothing open with a client yet.</span>
          )}
        </div>
        <div className="wrap pages-wrap proposals">
          <div className="proposal-lanes">
            {PROPOSAL_STATUSES.map((s) => {
              const items = list.filter((p) => p.status === s);
              return (
                <section className="proposal-lane" data-status={s} key={s}>
                  <header className="proposal-lane-head">
                    <h3
                      {...(s === "waiting"
                        ? { "data-tip": "", "data-tip-title": "Waiting for customer response" }
                        : {})}
                    >
                      {STATUS_PILL[s][1]}
                    </h3>
                    <span className="count">{items.length}</span>
                  </header>
                  <div className="proposal-lane-cards">
                    {!data ? (
                      <span className="skel" />
                    ) : (
                      items.map((p) => {
                        const checks = checksFor(p);
                        return (
                          <article className="proposal-card" id={proposalRowId(p.id)} key={p.id}>
                            <div className="proposal-card-head">
                              <div className="proposal-card-name">
                                <span className="proposal-client">{p.client}</span>
                                {p.email ? <span className="sub pages-sub">{p.email}</span> : null}
                              </div>
                              <span className="proposal-card-amount">
                                <Money>{money(p.amount, p.currency)}</Money>
                              </span>
                            </div>
                            <div className="proposal-card-title">{p.title}</div>
                            {checks.length || p.inquiry_at ? (
                              <div className="proposal-card-meta">
                                {checks.length ? (
                                  <span
                                    className="check-badge"
                                    role="img"
                                    data-tone={checkTone(checks)}
                                    data-tip=""
                                    data-tip-title={`The four checks: ${checkBadge(checks)}`}
                                    data-tip-groups={JSON.stringify(
                                      (
                                        [
                                          ["missing", "Missing"],
                                          ["flagged", "Flagged"],
                                          ["passed", "Passed"],
                                        ] as const
                                      )
                                        .map(([state, title]) => ({
                                          title,
                                          tone: state,
                                          items: checks
                                            .filter((c) => c.state === state)
                                            .map((c) => [
                                              c.reason,
                                              state === "missing" ? `Ask: ${CHECK_QUESTIONS[c.name]}` : "",
                                            ]),
                                        }))
                                        .filter((group) => group.items.length),
                                    )}
                                    aria-label={`The four checks on ${p.title}: ${checkBadge(checks)}`}
                                  >
                                    {checkBadge(checks)}
                                  </span>
                                ) : null}
                                {p.inquiry_at ? (
                                  <span
                                    className="sub pages-sub proposal-inquiry"
                                    data-tip={p.inquiry_at}
                                    data-tip-title="Inquiry received"
                                  >
                                    Inquiry received {p.inquiry_at}
                                  </span>
                                ) : null}
                              </div>
                            ) : null}
                            <ProposalWorkRow proposal={p} work={data.work?.[p.id]} />
                            {p.notes ? (
                              <span className="clamp" data-tip={p.notes} data-tip-title="Notes">
                                {p.notes}
                              </span>
                            ) : null}
                            {p.source || mac ? (
                              <div className="proposal-card-foot">
                                {p.source ? (
                                  <a
                                    className="plain sub pages-sub"
                                    href={`/api/proposals/source?path=${encodeURIComponent(p.source)}`}
                                    target="_blank"
                                    rel="noopener"
                                  >
                                    Full email
                                  </a>
                                ) : null}
                                {mac ? (
                                  <div className="actions pages-actions">
                                    {p.status === "draft" ? (
                                      <button
                                        className="btn icon-btn"
                                        type="button"
                                        data-tip=""
                                        data-tip-title={
                                          p.email ? "Send a proposal as email" : "No email address for this client"
                                        }
                                        aria-label={
                                          p.email
                                            ? `Send proposal for ${p.title} to ${p.email}`
                                            : `No email address to send ${p.title} to`
                                        }
                                        aria-disabled={p.email ? undefined : true}
                                        onClick={() => {
                                          if (p.email) send(p);
                                        }}
                                      >
                                        <Icon name="send" />
                                      </button>
                                    ) : null}
                                    {p.status === "pending" ? (
                                      <>
                                        <button
                                          className="btn"
                                          type="button"
                                          aria-label={`Approve ${p.title}`}
                                          onClick={() => decide(p, "approved")}
                                        >
                                          Approve
                                        </button>
                                        <button
                                          className="btn"
                                          type="button"
                                          aria-label={`Reject ${p.title}`}
                                          onClick={() => decide(p, "rejected")}
                                        >
                                          Reject
                                        </button>
                                      </>
                                    ) : null}
                                    <button
                                      className="btn icon-btn"
                                      type="button"
                                      data-tip=""
                                      data-tip-title="Edit"
                                      aria-label={`Edit ${p.title}`}
                                      onClick={() => setForm(asDraft(p))}
                                    >
                                      <Icon name="pencil" />
                                    </button>
                                    <button
                                      className="btn icon-btn"
                                      type="button"
                                      data-tip=""
                                      data-tip-title="Delete"
                                      aria-label={`Delete ${p.title}`}
                                      onClick={() => remove(p)}
                                    >
                                      <Icon name="trash" />
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                          </article>
                        );
                      })
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      </section>
      {mac && form ? (
        <ProposalForm key={form.id ?? "new"} draft={form} onSaved={saved} onCancel={() => setForm(null)} />
      ) : null}
    </div>
  );
}
