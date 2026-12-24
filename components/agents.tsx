"use client";

import { ago, duration, runLabel, STATUS_RANK, schedule, shortRole, status } from "@/lib/format";
import { READ_INTERVALS } from "@/lib/intervals";
import { moveTime } from "@/lib/journey";
import { RUNS_SHOWN, type RunRow } from "@/lib/runs";
import { jobHref, useZones } from "./cron";
import { useApi, useLive } from "./data";
import { RepoCard } from "./repo-mark";
import { ModelCell, RunningNow, useRunning } from "./running";
import { SetUpNote } from "./setup";
import { Dash, PanelHead, SkelRows } from "./ui";

export interface Agent {
  name: string;
  model?: string;
  provider?: string;
  role?: string;
  last_session?: number;
  machine: string;
  busy: any[];
  cronJobs: any[];
  note: string;
}

export function useAgents(): Agent[] | null {
  const { state } = useLive();
  const running = useRunning();
  if (!state || !running) return null;
  return state.machines
    .flatMap((m: any) =>
      (m.profiles || []).map((p: any) => {
        const sched = p.name === "default" ? "Hermes" : `Hermes (${p.name})`;
        return {
          ...p,
          machine: m.name,
          busy: running.filter((r) => r.machine === m.name && r.name === p.name),
          cronJobs: (m.jobs || []).filter((j: any) => j.scheduler === sched),
          note: state.agent_notes?.[p.name] || shortRole(p.role),
        };
      }),
    )
    .sort((a: Agent, b: Agent) => a.name.localeCompare(b.name) || a.machine.localeCompare(b.machine));
}

function CronCount({ p }: { p: Agent }) {
  const on = p.cronJobs.filter((j) => j.enabled).length;
  const off = p.cronJobs.length - on;
  if (!p.cronJobs.length) return <Dash />;
  return (
    <>
      {on}
      {off ? (
        <>
          {" "}
          <span className="sub">+{off} paused</span>
        </>
      ) : null}
    </>
  );
}

const go = (href: string) => (e: React.MouseEvent) => {
  if (!(e.target as HTMLElement).closest("a")) location.hash = href;
};

export function AgentsPage() {
  const pool = useAgents();
  return (
    <div className="page">
      <RunningNow />
      <section className="panel">
        <PanelHead icon="bot" title="All agents">
          <span className="count">{pool?.length ?? 0}</span>
          <span className="sub">every Hermes profile on every machine</span>
        </PanelHead>
        <div className="wrap">
          <table className="fit pool">
            <thead>
              <tr>
                <th>Status</th>
                <th>Profile</th>
                <th>Note</th>
                <th>Type</th>
                <th>Model</th>
                <th>Machine</th>
                <th className="num">Routines</th>
              </tr>
            </thead>
            <tbody>
              {!pool ? (
                <SkelRows n={8} cols={7} />
              ) : pool.length ? (
                pool.map((p) => {
                  const href = `#/agents/${p.machine}/${p.name}`;
                  return (
                    <tr className="row" key={`${p.machine}/${p.name}`} onClick={go(href)}>
                      <td>
                        {p.busy.length ? (
                          p.busy.map((r, i) => (
                            <span key={i}>
                              {i ? " " : ""}
                              <span className="pill agent">{runLabel(r)}</span>
                            </span>
                          ))
                        ) : (
                          <span className="sub">Idle</span>
                        )}
                      </td>
                      <td>
                        <a className="plain mono" href={href}>
                          {p.name}
                        </a>
                      </td>
                      <td className="role">{p.note ? p.note : <span className="sub">No note yet</span>}</td>
                      <td>Hermes</td>
                      <td>
                        <ModelCell model={p.model} provider={p.provider} />
                      </td>
                      <td>{p.machine}</td>
                      <td className="num mono">
                        <CronCount p={p} />
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="sub">
                    <SetUpNote text="No Hermes profiles found." id="hermes" what="the Hermes routines and profiles" />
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

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

const runStart = (r: RunRow) => moveTime(new Date(r.at * 1000).toISOString());

const runFacts = (r: RunRow) =>
  JSON.stringify([
    ["Started", new Date(r.at * 1000).toLocaleString()],
    ["Took", r.seconds == null ? "—" : duration(r.seconds)],
    ["Log", r.file],
  ]);

export function RecentRuns({ name }: { name: string }) {
  const { data, error, isLoading } = useApi<{ runs: RunRow[] }>(
    `/api/runs?profile=${encodeURIComponent(name)}`,
    READ_INTERVALS.apiDefault,
  );
  const rows = data?.runs ?? [];
  return (
    <section className="panel">
      <PanelHead icon="clock" title="Recent work">
        {data ? <span className="count">{rows.length}</span> : null}
        <span className="sub">the last {RUNS_SHOWN} foreman runs by this profile, newest first</span>
      </PanelHead>
      <div className="wrap">
        <table className="runs">
          <thead>
            <tr>
              <th>When</th>
              <th>Card</th>
              <th>What it did</th>
              <th>Result</th>
              <th className="num">Took</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <SkelRows n={4} cols={5} />
            ) : error ? (
              <tr>
                <td colSpan={5} className="sub">
                  Could not read this profile&apos;s runs: {String((error as Error).message)}
                </td>
              </tr>
            ) : rows.length ? (
              rows.map((r) => (
                <tr key={r.file} data-tip={r.file} data-tip-title={r.machine} data-tip-facts={runFacts(r)}>
                  <td className="mono">{runStart(r)}</td>
                  <td className="card">
                    {r.card == null ? (
                      <Dash />
                    ) : (
                      <span className="crew-card">
                        <RepoCard repo={r.repo} number={r.card} />
                        {r.title ? (
                          <>
                            {" "}
                            <span className="sub">{r.title}</span>
                          </>
                        ) : null}
                      </span>
                    )}
                  </td>
                  <td className="wide what">{r.what ?? <span className="sub">No report</span>}</td>
                  <td className="result">{r.result}</td>
                  <td className="num mono">{r.seconds == null ? <Dash /> : duration(r.seconds)}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5} className="sub">
                  No runs yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function AgentPage({ machine, name }: { machine: string; name: string }) {
  const pool = useAgents();
  const zones = useZones();
  const a = pool?.find((p) => p.machine === machine && p.name === name);
  const jobs = a
    ? a.cronJobs
        .map((j) => ({ ...j, s: status(j) }))
        .sort(
          (x, y) =>
            STATUS_RANK[x.s as keyof typeof STATUS_RANK] - STATUS_RANK[y.s as keyof typeof STATUS_RANK] ||
            x.name.localeCompare(y.name),
        )
    : [];
  return (
    <div className="page">
      <div className="page-head">
        <div className="crumbs">
          <a href="#/agents">&larr; All agents</a>
        </div>
        <p>{a ? a.note || "" : "Loading…"}</p>
      </div>
      <section className="panel">
        <dl className="facts">
          {a && (
            <>
              <Fact label="Type">Hermes</Fact>
              <Fact label="Machine">{machine}</Fact>
              <Fact label="Model">{a.model ? <span className="mono">{a.model}</span> : "—"}</Fact>
              <Fact label="Provider">{a.provider || "—"}</Fact>
              <Fact label="Status">
                {a.busy.length
                  ? a.busy.map((r, i) => (
                      <span key={i}>
                        {i ? " " : ""}
                        <span className="pill agent">
                          {runLabel(r)}
                          {r.repo ? ` · ${r.repo}` : ""}
                        </span>
                      </span>
                    ))
                  : "Idle"}
              </Fact>
              <Fact label="Last session">{a.last_session ? ago(new Date(a.last_session * 1000)) : "never"}</Fact>
            </>
          )}
        </dl>
      </section>
      <RecentRuns name={name} />
      <section className="panel">
        <PanelHead icon="bot" title="Role">
          <span className="sub">the first sentence of the profile&apos;s rules</span>
        </PanelHead>
        <div className="role-text">
          {a ? a.role ? a.role : <span className="sub">This profile uses the stock Hermes rules.</span> : null}
        </div>
      </section>
      <section className="panel">
        <PanelHead icon="clock" title="Routines it runs" />
        <div className="wrap">
          <table>
            <thead>
              <tr>
                <th>Status</th>
                <th>Routine</th>
                <th>Schedule</th>
                <th>Runs</th>
                <th>Last run</th>
                <th>Last result</th>
              </tr>
            </thead>
            <tbody>
              {a ? (
                jobs.length ? (
                  jobs.map((j) => (
                    <tr className={`row ${j.enabled ? "" : "off"}`} key={j.id} onClick={go(jobHref({ ...j, machine }))}>
                      <td>
                        <span className={`pill ${j.s.toLowerCase()}`}>
                          <span className="dot" />
                          {j.s}
                        </span>
                      </td>
                      <td>
                        <span className="mono">{j.name}</span>
                      </td>
                      <td>{schedule(j.schedule, zones.zone(j.machine), zones.first)}</td>
                      <td className="sub">{j.agent ? "agent" : "script"}</td>
                      <td className="sub">{ago(j.last_run_at)}</td>
                      <td>{j.last_status || "—"}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="sub">
                      This profile runs no routines.
                    </td>
                  </tr>
                )
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
