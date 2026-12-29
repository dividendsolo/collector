"use client";

import { useState } from "react";
import { type CardStartConfig, cardStartLabel } from "@/lib/card-start";
import { dateTime } from "@/lib/clock";
import { runTone } from "@/lib/crew";
import { duration, runDoing } from "@/lib/format";
import { cardRowId } from "@/lib/jump";
import { cardKey, kindClass } from "@/lib/kinds";
import { isRead } from "@/lib/snapshot";
import { statusPill } from "@/lib/status-colors";
import {
  BLOCKED,
  cardState,
  crewCards,
  currentWork,
  dropPastWaits,
  holdLacksReason,
  holdText,
  holdTip,
  runMachine,
  runName,
  runningTip,
  runTime,
  runWait,
  type Staleness,
  scheduledHold,
  staleness,
  type WorkRow,
  type WorkRun,
  waitedSeconds,
  waitsOn,
  waitTone,
} from "@/lib/work";
import { useLive } from "./data";
import { useKinds } from "./kinds-context";
import { RepoCard, RepoMark } from "./repo-mark";
import { SetUpNote } from "./setup";
import { useSide } from "./side";
import { Dash, Icon, PanelHead, Pill, SkelRows } from "./ui";

export type Run = WorkRun;

export function useRunning(): Run[] | null {
  const { state } = useLive();
  if (!state) return null;
  return dropPastWaits(
    state.machines
      .flatMap((m: any) => (m.running || []).map((r: any) => ({ ...r, machine: m.name })))
      .sort((a: Run, b: Run) => b.seconds - a.seconds),
    Date.now() / 1000,
  );
}

export const runningTipProps = (runs: Run[] | null): Record<string, string> =>
  runs?.length
    ? {
        "data-tip": "",
        "data-tip-title": "Running now",
        "data-tip-facts": JSON.stringify(runningTip(runs, undefined)),
      }
    : {};

export const pillClass = (r: Run) => (r.wait ? "waiting" : r.type);

export const ModelCell = ({ model, provider }: { model?: string; provider?: string | null }) =>
  model ? (
    <>
      <span className="mono running-mono">{model.split("/").pop()}</span>
      {provider ? (
        <>
          {" "}
          <span className="sub running-sub">{provider}</span>
        </>
      ) : null}
    </>
  ) : (
    <Dash />
  );

export function RunningNow() {
  const kinds = useKinds();
  const running = useRunning();
  return (
    <section className="panel" id="running">
      <PanelHead icon="play" title="Running now">
        <span className="count running-count" {...runningTipProps(running)} tabIndex={running?.length ? 0 : undefined}>
          {running?.length ?? 0}
        </span>
      </PanelHead>
      <div className="wrap">
        <table>
          <thead>
            <tr>
              <th>Type</th>
              <th>Name / profile</th>
              <th>Model</th>
              <th>Task</th>
              <th>Machine</th>
              <th>Card</th>
              <th className="num">Running for</th>
            </tr>
          </thead>
          <tbody>
            {!running ? (
              <SkelRows n={2} cols={7} />
            ) : running.length ? (
              running.map((r, i) => {
                return (
                  <tr
                    key={`${r.machine}-${r.repo}-${r.card}-${i}`}
                    className={r.card == null ? undefined : kindClass(kinds[cardKey(r.repo ?? "", r.card)])}
                  >
                    <td>
                      <span className={`pill running-pill ${pillClass(r)}${r.wait ? " running-waiting" : ""}`}>
                        <Icon name={r.type === "agent" ? "bot" : "term"} />
                        {r.type}
                      </span>
                    </td>
                    <td className="mono running-mono">{runName(r)}</td>
                    <td>
                      <ModelCell model={r.model} provider={r.provider} />
                    </td>
                    <td className="task running-task">
                      {runWait(r) || runDoing(r)}
                      {r.feature ? (
                        <>
                          {" "}
                          <span className="sub running-sub">{r.feature}</span>
                        </>
                      ) : null}
                    </td>
                    <td>{runMachine(r)}</td>
                    <td className="mono running-mono">
                      <RepoCard repo={r.repo} number={r.card} />
                    </td>
                    <RunTime r={r} />
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={7} className="sub running-sub">
                  No agent or script is running.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const SCHEDULED_SHOWN = 10;
const RunTime = ({ r }: { r: Run }) => (
  <td
    className={`num mono running-mono ${r.kind === "build" && runTone(r.seconds) === "red" ? "stuck" : r.kind === "build" && runTone(r.seconds) === "amber" ? "long" : ""}`}
  >
    {runTime(r)}
  </td>
);

const DAY_S = 86_400;
const waited = (s: number) =>
  s < DAY_S ? duration(s) : `${Math.floor(s / DAY_S)} d ${Math.floor((s % DAY_S) / 3600)} h`;

export function WaitedTime({ card, cards }: { card: WorkRow["card"]; cards: NonNullable<WorkRow["card"]>[] }) {
  const scheduled = card && card.closed_at == null ? scheduledHold(card, cards) : null;
  if (scheduled) return <td className="num mono running-mono waited">{holdText(scheduled.hold)}</td>;
  const at = card?.since ? Date.parse(card.since) : Number.NaN;
  const tone = card ? waitTone(card) : "";
  if (!card || card.closed_at != null || Number.isNaN(at))
    return (
      <td className="num">
        <Dash />
      </td>
    );
  return (
    <td
      className={tone ? `num mono running-mono waited ${tone}` : "num mono running-mono waited"}
      title={`In ${card.lane} since ${dateTime(at, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`}
    >
      {waited(Math.max(0, (Date.now() - at) / 1000))}
    </td>
  );
}

function WaitsOn({ refName, url, moving }: { refName: string; url: string; moving: boolean }) {
  const { board } = useLive();
  const pull = /\/pull\/\d+/.test(url);
  const [repo, number] = pull ? refName.split("#") : ["", ""];
  const other = pull
    ? undefined
    : ((board?.work?.cards ?? []).find((c: WorkRow["card"]) => c?.url === url) as WorkRow["card"]);
  const facts = other
    ? [
        ["Status", other.lane === "scheduled" ? `scheduled · ${holdText(other.hold)}` : other.lane],
        ...(waitedSeconds(other) && other.lane !== "scheduled" ? [["Waiting", waited(waitedSeconds(other))]] : []),
        ...(waitsOn(other).length
          ? [
              [
                "Waits on",
                waitsOn(other)
                  .map((a) => a.ref)
                  .join(", "),
              ],
            ]
          : []),
      ]
    : [["Status", "closed or not on the board"]];
  if (pull)
    return (
      <a
        className={`plain running-plain${moving ? " moving" : ""}`}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`PR ${refName}`}
      >
        <RepoMark repo={repo} />
        {`PR #${number}`}
      </a>
    );
  return (
    <span
      className={`plain running-plain card-tip running-card-tip${moving ? " moving" : ""}`}
      tabIndex={0}
      role="button"
      aria-label={refName}
      data-tip-title={other ? `${refName}: ${other.title}` : refName}
      data-tip-facts={JSON.stringify(facts)}
    >
      <RepoMark repo={refName.split("#")[0]} />#{refName.split("#")[1]}
    </span>
  );
}

function StateCell({ row }: { row: WorkRow }) {
  const { state, board } = useLive();
  const stale: Staleness = staleness(state);
  const shown = cardState(row, stale, board?.tickets?.working);
  const hold = row.card?.lane === "scheduled" ? row.card.hold : null;
  const blockers = row.card?.lane === BLOCKED ? (row.card?.blockers ?? []) : [];
  const tip = holdTip(hold);
  const deck = row.onDeck ?? [];
  return (
    <td className="status running-status">
      <div className="work-state">
        {row.run ? (
          <span className={`pill running-pill ${pillClass(row.run)}${row.run.wait ? " running-waiting" : ""}`}>
            <Icon name={row.run.type === "agent" ? "bot" : "term"} />
            {row.run.type}
          </span>
        ) : shown === "session" ? (
          <span className="pill running-pill agent">
            <Icon name="bot" />
            agent
          </span>
        ) : (
          <span data-tip={tip?.text} data-tip-title={tip?.title} tabIndex={tip ? 0 : undefined}>
            <Pill
              cls={
                shown?.includes("stale") || shown?.endsWith("unread") || holdLacksReason(hold)
                  ? "warning"
                  : statusPill(row.state)
              }
              dot={false}
            >
              {shown}
            </Pill>
          </span>
        )}
        {blockers.length || hold?.after.length ? (
          <span className={`sub running-sub${deck.length ? " on-deck" : ""}`}>
            {blockers.length ? "by\u00a0" : "after\u00a0"}
            {(blockers.length ? blockers : (hold?.after ?? [])).map((a, i) => (
              <span key={a.url}>
                {i ? ", " : ""}
                <WaitsOn refName={a.ref} url={a.url} moving={deck.includes(a.ref)} />
              </span>
            ))}
          </span>
        ) : null}
        {deck.length ? (
          <Pill cls="deck" dot={false}>
            on deck
          </Pill>
        ) : null}
      </div>
    </td>
  );
}

function StartButton({ card, start }: { card: NonNullable<WorkRow["card"]>; start: CardStartConfig | null }) {
  const { tick } = useLive();
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const [setUp, setSetUp] = useState("");
  const label = cardStartLabel(start);
  const title = `${label} on ${card.repo}#${card.number}`;
  const click = async () => {
    setBusy(true);
    setWhy("");
    setSetUp("");
    try {
      const r = await fetch("/api/card-start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repo: card.repo, number: card.number }),
      });
      const body = await r.json().catch(() => ({}));
      if (r.ok) tick();
      else {
        setWhy(body.why || `failed (${r.status})`);
        setSetUp(body.setUp || "");
      }
    } catch (e) {
      setWhy((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <span className="card-start">
      {why ? (
        setUp ? (
          <SetUpNote text={why} id={setUp} what="the agent" />
        ) : (
          <span className="why running-why">{why}</span>
        )
      ) : null}
      <button
        type="button"
        className="btn running-btn"
        onClick={click}
        disabled={busy}
        title={title}
        aria-label={title}
      >
        <Icon name="play" />
        <span className="label running-label">{busy ? "Starting…" : label}</span>
      </button>
    </span>
  );
}

export function CurrentWork() {
  const kinds = useKinds();
  const { state, board } = useLive();
  const mac = useSide() === "mac";
  const machines = (state?.machines || []).filter(isRead);
  const foremanRuns = machines.some((m) => m.crew?.foreman);
  const [all, setAll] = useState(false);
  const runs = useRunning();
  const work = board?.work;
  const onCrew = new Set([
    ...crewCards(machines),
    ...((state?.card_sessions as { repo: string; number: number }[]) || []).map((s) => `${s.repo}#${s.number}`),
  ]);
  const rows =
    runs && work?.loaded && state
      ? currentWork(work.cards, work.closed || [], runs, board?.tickets?.each || [], undefined, onCrew).filter(
          (r) => r.run || r.local || (r.state !== "agent-in-progress" && r.state !== "verify-in-progress"),
        )
      : null;
  const scheduled = rows ? rows.filter((r) => r.state === "scheduled" && !r.run) : [];
  const waitingRuns = runs?.filter((r) => r.wait).length ?? 0;
  const hidden = all ? 0 : Math.max(0, scheduled.length - SCHEDULED_SHOWN);
  const cut = new Set(hidden ? scheduled.slice(SCHEDULED_SHOWN).map((r) => r.key) : []);
  const shown = rows ? rows.filter((r) => !cut.has(r.key)) : null;
  return (
    <section className="panel" id="current-work">
      <PanelHead icon="play" title="Current work">
        <span className="count running-count">{rows?.filter((r) => r.state !== "closed").length ?? 0}</span>
        {waitingRuns ? (
          <span className="count running-count waiting running-waiting">{waitingRuns} waiting</span>
        ) : null}
      </PanelHead>
      <div className="wrap scroll">
        <table>
          <thead>
            <tr>
              <th>Status</th>
              <th>Card</th>
              <th className="num">Waiting for</th>
            </tr>
          </thead>
          <tbody>
            {!shown || !state ? (
              <SkelRows n={3} cols={3} />
            ) : shown.length ? (
              shown.map((row) => {
                const r = row.run;
                const c = row.card;
                const repo = c?.repo ?? r?.repo;
                const num = c?.number ?? r?.card;
                return (
                  <tr
                    key={row.key}
                    id={c && !r ? cardRowId(c.repo, c.number) : undefined}
                    className={
                      [
                        row.state === "closed" ? "done" : "",
                        num == null ? "" : kindClass(kinds[cardKey(c?.repo ?? repo ?? "", num)]),
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                  >
                    <StateCell row={row} />
                    <td className="mono running-mono">
                      <RepoCard repo={c?.repo ?? repo} number={num} />
                      {mac && !foremanRuns && c && !r && row.state !== "closed" ? (
                        <StartButton card={c} start={(state.card_start as CardStartConfig | null) ?? null} />
                      ) : null}
                    </td>
                    {r ? <RunTime r={r} /> : <WaitedTime card={row.card} cards={work?.cards ?? []} />}
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={3} className="sub running-sub">
                  No open work and nothing running.
                </td>
              </tr>
            )}
            {hidden ? (
              <tr>
                <td colSpan={3}>
                  <button type="button" className="btn running-btn" onClick={() => setAll(true)}>
                    Show all {scheduled.length} scheduled
                  </button>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
