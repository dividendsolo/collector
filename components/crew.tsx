"use client";

import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  type CardRef,
  type CrewRow as CrewRowUnion,
  crewRows,
  crewTone,
  type GateProgress,
  gateGroups,
  gateItems,
  gateLabel,
  gateTone,
  type IdleCrewRow,
  type ModelFallback,
  modelWhy,
  type QueuedGate,
  saidCard,
  saidNote,
  sectionStates,
  tickingShort,
  type WaitingCrewRow,
  type WorkingCrewRow,
} from "@/lib/crew";
import { duration } from "@/lib/format";
import { cardKey, kindClass } from "@/lib/kinds";
import { providerMark } from "@/lib/provider-mark";
import { shortRepo } from "@/lib/repo-icon";
import { isRead } from "@/lib/snapshot";
import { runWait } from "@/lib/work";
import { useLive } from "./data";
import { useKinds } from "./kinds-context";
import { RepoCard } from "./repo-mark";
import { SetUpNote } from "./setup";
import { Icon, type IconName, PanelHead, SkelRows } from "./ui";

type CrewRow = CrewRowUnion & { session?: boolean };

const noCrewState = (state: never): never => {
  throw new Error(`unexpected crew state: ${String(state)}`);
};

type CrewModelFields = {
  model?: string;
  provider?: string;
  profile?: string;
  modelReason?: string;
  modelFallback?: ModelFallback;
  number?: string;
  providerIcon?: string;
  queued?: QueuedGate[];
};

const modelFields = (r: CrewRow): CrewModelFields => {
  switch (r.state) {
    case "working":
      return {
        model: r.model,
        provider: r.provider,
        profile: r.profile,
        modelReason: r.modelReason,
        modelFallback: r.modelFallback,
        number: r.number,
        providerIcon: r.providerIcon,
        queued: r.queued,
      };
    case "waiting":
    case "paused":
      return {
        model: r.model,
        provider: r.provider,
        profile: r.profile,
        modelReason: r.modelReason,
        modelFallback: r.modelFallback,
        number: r.number,
      };
    case "free":
    case "unreachable":
      return { number: r.number };
    case "idle":
      return {};
  }
};

function agentFacts(r: CrewRow, crewModel?: string, since = 0): string | undefined {
  const f = modelFields(r);
  const why = modelWhy({
    model: f.model,
    profile: f.profile,
    modelReason: f.modelReason,
    modelFallback: f.modelFallback,
    crewModel,
  });
  const longest = f.queued?.reduce((a, b) => (b.seconds > a.seconds ? b : a), f.queued[0]);
  const facts: [string, string][] = [
    ...(f.model ? ([["Model", f.model]] as [string, string][]) : []),
    ...(f.provider ? ([["Provider", f.provider]] as [string, string][]) : []),
    ...(f.profile ? ([["Profile", f.profile]] as [string, string][]) : []),
    ...(why ? ([["Why this model", why]] as [string, string][]) : []),
    ...(f.queued?.length ? ([["Queued", `${f.queued.length} waiting`]] as [string, string][]) : []),
    ...(longest
      ? ([
          [
            "Longest wait",
            `${shortRepo(longest.card.repo)}#${longest.card.number}, ${tickingShort(longest.seconds, since)}`,
          ],
        ] as [string, string][])
      : []),
  ];
  return facts.length ? JSON.stringify(facts) : undefined;
}

const notRunning = (r: CrewRow) => {
  switch (r.state) {
    case "idle":
      return !r.wait;
    case "free":
    case "paused":
    case "unreachable":
    case "working":
    case "waiting":
      return false;
    default:
      return noCrewState(r);
  }
};

const pinned = (r?: CrewRow) => Boolean(r && (r.session || r.position === "waiting crew"));

function IdleRow({ r, since }: { r: IdleCrewRow; since: number }) {
  const card = saidCard(r.now);
  return (
    <span className="crew-idle" data-tip={r.now} data-tip-title={r.position} tabIndex={0}>
      {r.saidAt != null ? (
        <>
          <span className="sub">last</span>
          <span className="crew-next-at">{tickingShort(r.saidAt, since)} ago</span>
          <span className="crew-sep" />
        </>
      ) : r.next ? (
        <>
          <span className="sub">{r.position === "waiting crew" ? "next scan" : "next"}</span>
          <span className="crew-next-at">{r.next}</span>
          {r.last ? <span className="crew-sep" /> : null}
        </>
      ) : (
        <NotRunning />
      )}
      {r.doing ? <span className="crew-step">{r.doing}</span> : null}
      {card ? (
        <span className="crew-said-card">
          <RepoCard repo={card.repo} number={card.number} />
        </span>
      ) : null}
      {r.next ? (
        r.last ? (
          <span className="crew-idle-last">
            <span className="sub">last</span> {r.last}
          </span>
        ) : null
      ) : (
        <MarqueeStep key={r.now} label={saidNote(r.now)} />
      )}
    </span>
  );
}

function NotRunning({ word = "not running" }: { word?: string }) {
  return (
    <>
      <span className="crew-not-running">{word}</span>
      <span className="crew-sep" />
    </>
  );
}

export function useSince(at: number | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return at ? Math.max(0, (now - at * 1000) / 1000) : 0;
}

function useSettled(ready: boolean) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!ready || settled) return;
    const frame = requestAnimationFrame(() => setSettled(true));
    return () => cancelAnimationFrame(frame);
  }, [ready, settled]);
  return settled;
}

const LIVE_MS = 2000;

const MARQUEE_GAP = 24;
const MARQUEE_SPEED = 30;

function MarqueeStep({ label }: { label: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const one = useRef<HTMLSpanElement>(null);
  const [loop, setLoop] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    const text = one.current;
    if (!el || !text) return;
    const measure = () => {
      const width = text.scrollWidth - (el.classList.contains("overflow") ? MARQUEE_GAP : 0);
      setLoop(width > el.clientWidth ? Math.ceil(width + MARQUEE_GAP) : 0);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <span
      ref={box}
      className={loop ? "crew-step overflow" : "crew-step"}
      {...(loop ? { "data-tip": "", "data-tip-title": label } : {})}
      style={
        loop
          ? ({
              "--marquee-shift": `-${loop}px`,
              "--marquee-time": `${Math.round((loop / MARQUEE_SPEED) * 1000)}ms`,
              "--marquee-gap": `${MARQUEE_GAP}px`,
            } as React.CSSProperties)
          : undefined
      }
    >
      <span className="crew-step-text">
        <span ref={one} className="crew-step-one">
          {label}
        </span>
        {loop ? (
          <span className="crew-step-one" aria-hidden="true">
            {label}
          </span>
        ) : null}
      </span>
    </span>
  );
}

const batchTip = (gate: GateProgress, seconds?: number) => {
  const next = gate.checks[gate.at + 1];
  const facts: [string, string][] = [
    ["Done", `${gate.at}`],
    ["Left after this one", `${Math.max(0, gate.checks.length - gate.at - 1)}`],
    ...(next ? ([["Next", next]] as [string, string][]) : []),
    ...(seconds === undefined ? [] : ([["Batch started", `${duration(seconds)} ago`]] as [string, string][])),
  ];
  return {
    "data-tip": "",
    "data-tip-title": `Triaging card ${Math.min(gate.at + 1, gate.checks.length)} of ${gate.checks.length}`,
    "data-tip-facts": JSON.stringify(facts),
    tabIndex: 0,
  };
};

export function GateStep({ gate, title, label: fixed }: { gate: GateProgress; title?: string; label?: string }) {
  const [pulse, setPulse] = useState(0);
  const label = fixed ?? gateLabel(gate, pulse);
  const lead = gate.also.length ? gate.doing : undefined;
  const at = Math.min(gate.at + 1, gate.checks.length);
  const heading = `check ${at} of ${gate.checks.length}`;
  const parts = gate.parts;
  const read = parts ? `${heading}: ${gate.doing}, ${parts.done} of ${parts.total} done` : `${heading}: ${gate.doing}`;
  return (
    <span
      className="crew-gate fixes-crew-gate"
      data-tip=""
      data-tip-title={title ?? "The foreman's checks"}
      data-tip-items={JSON.stringify(gateItems(gate))}
    >
      <MarqueeStep key={label} label={label} />
      <span
        className="crew-segs fixes-crew-segs"
        onAnimationIteration={(e) => {
          if (lead && (e.target as HTMLElement).dataset.check === lead) setPulse((p) => p + 1);
        }}
        role="img"
        aria-label={read}
      >
        {gateGroups(gate).map((group) => (
          <span key={group[0]?.check} className="crew-seg-group" style={{ flex: group.length }}>
            {group.map(({ check, state }) => (
              <span
                key={check}
                className={
                  state === "next"
                    ? "crew-seg"
                    : state === "now" && parts && check === gate.doing
                      ? "crew-seg now split"
                      : `crew-seg ${state}`
                }
                data-check={check === lead ? check : undefined}
              >
                {state === "now" && parts && check === gate.doing
                  ? sectionStates(parts).map((section, j) => (
                      <span
                        key={`${section} ${j}`}
                        className={section === "next" ? "crew-part" : `crew-part ${section}`}
                      />
                    ))
                  : null}
              </span>
            ))}
          </span>
        ))}
      </span>
    </span>
  );
}

export function livePhase(repo: string, number: number): string {
  let h = 2166136261;
  for (const ch of `${repo}#${number}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return `-${(h >>> 0) % LIVE_MS}ms`;
}

function ProviderMarkIcon({
  model,
  provider,
  profile,
  reason,
  fallback,
  crewModel,
  pulse,
}: {
  model?: string;
  provider?: string;
  profile?: string;
  reason?: string;
  fallback?: ModelFallback;
  crewModel?: string;
  pulse?: string;
}) {
  const row = useId();
  const mark = providerMark(model, provider);
  if (!mark) return null;
  const own = (text: string) => text.replace(/pm-[a-z]+-\d+/g, (id) => `${id}${row}`);
  const facts: [string, string][] = [["Model", model ?? "unknown"]];
  if (provider) facts.push(["Provider", provider]);
  const why = modelWhy({ model, profile, modelReason: reason, modelFallback: fallback, crewModel });
  if (why) facts.push(["Why this model", why]);
  return (
    <span
      className={pulse ? "provider-mark crew-model" : "provider-mark"}
      style={pulse ? { animationDelay: pulse } : undefined}
      role="img"
      data-tip=""
      data-tip-title={mark.name}
      data-tip-facts={JSON.stringify(facts)}
      tabIndex={0}
      aria-label={`${mark.name}: ${model ?? "unknown model"}`}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {mark.gradients?.length ? (
          <defs>
            {mark.gradients.map((g) => (
              <linearGradient key={g.id} id={own(g.id)} x1={g.x1} x2={g.x2} y1={g.y1} y2={g.y2}>
                {g.stops.map((stop) => (
                  <stop
                    key={`${stop.offset}${stop.color}`}
                    offset={stop.offset}
                    stopColor={stop.color}
                    stopOpacity={stop.opacity}
                  />
                ))}
              </linearGradient>
            ))}
          </defs>
        ) : null}
        {mark.paths.map((path) => (
          <path
            key={path.d.slice(0, 24)}
            d={path.d}
            fill={own(path.fill)}
            fillRule={path.rule as "evenodd" | "nonzero" | undefined}
          />
        ))}
      </svg>
    </span>
  );
}

const modelOf = (r: CrewRow) => {
  const f = modelFields(r);
  return {
    model: f.model,
    provider: f.provider,
    profile: f.profile,
    reason: f.modelReason,
    fallback: f.modelFallback,
  };
};

const pulsesModel = (r: CrewRow) => {
  switch (r.state) {
    case "working":
      return Boolean(r.card && (!r.gate || r.batch) && providerMark(r.model, r.provider));
    case "waiting":
      return Boolean(r.card && providerMark(r.model, r.provider));
    case "free":
    case "idle":
    case "paused":
    case "unreachable":
      return false;
  }
};

function QueuedGates({ queued, since }: { queued: QueuedGate[]; since: number }) {
  return (
    <span className="crew-queued-list">
      {queued.map((q) => (
        <span key={q.key} className="crew-queued-item">
          <RepoCard repo={q.card.repo} number={q.card.number} />
          <span className="crew-time" data-tone={gateTone(q.seconds, since) || undefined}>
            queued {tickingShort(q.seconds, since)}
          </span>
        </span>
      ))}
    </span>
  );
}

function CrewDoing({
  r,
  card,
  since,
  crewModel,
  openQueues,
}: {
  r: WorkingCrewRow | WaitingCrewRow;
  card: CardRef;
  since: number;
  crewModel?: string;
  openQueues: Set<string>;
}) {
  const gate = r.state === "working" ? r.gate : undefined;
  const batch = r.state === "working" ? r.batch : undefined;
  const batchSeconds = r.state === "working" ? r.batchSeconds : undefined;
  const queued = r.state === "working" ? r.queued : undefined;
  return (
    <span className={queued ? "crew-doing crew-queued" : "crew-doing"}>
      <span className="crew-lead" {...(batch && gate ? batchTip(gate, batchSeconds) : {})}>
        {gate && !batch ? null : pulsesModel(r) ? (
          <ProviderMarkIcon {...modelOf(r)} crewModel={crewModel} pulse={livePhase(card.repo, card.number)} />
        ) : (
          <span className="crew-live" style={{ animationDelay: livePhase(card.repo, card.number) }} />
        )}
        {r.runWait ? (
          <span className="crew-gate waiting crew-waiting">
            <MarqueeStep label={runWait({ wait: r.runWait })} />
          </span>
        ) : gate && !batch ? (
          <GateStep gate={gate} />
        ) : (
          <span className="crew-step" key={r.step}>
            {r.step ?? ""}
          </span>
        )}
      </span>
      <span className="crew-card">
        <RepoCard repo={card.repo} number={card.number} />
      </span>
      <span className="crew-time" data-tone={crewTone(r, since) || undefined}>
        {r.seconds != null ? tickingShort(r.seconds, since) : r.elapsed}
      </span>
      {r.stepSeconds != null ? <span className="crew-step-time">{tickingShort(r.stepSeconds, since)}</span> : null}
      {queued && openQueues.has(r.key) ? <QueuedGates queued={queued} since={since} /> : null}
    </span>
  );
}

function DoingCell({
  r,
  since,
  crewModel,
  openQueues,
}: {
  r: CrewRow;
  since: number;
  crewModel?: string;
  openQueues: Set<string>;
}) {
  switch (r.state) {
    case "working":
      if (!r.card)
        return (
          <td colSpan={2} className={r.wait ? "wide crew-wide waiting crew-waiting" : "wide crew-wide"}>
            {r.nowTitle ? <span title={r.nowTitle}>{r.now}</span> : r.now}
          </td>
        );
      return (
        <td colSpan={1} className={r.wait ? "wide crew-wide waiting crew-waiting" : "wide crew-wide"}>
          <CrewDoing r={r} card={r.card} since={since} crewModel={crewModel} openQueues={openQueues} />
        </td>
      );
    case "waiting":
      if (!r.card)
        return (
          <td colSpan={2} className="wide crew-wide">
            {r.now}
          </td>
        );
      return (
        <td colSpan={1} className="wide crew-wide">
          <CrewDoing r={r} card={r.card} since={since} crewModel={crewModel} openQueues={openQueues} />
        </td>
      );
    case "free":
      return (
        <td colSpan={2} className="wide">
          {r.nowTitle ? <span title={r.nowTitle}>{r.now}</span> : r.now}
        </td>
      );
    case "idle":
      if (r.calm || r.stopped)
        return (
          <td colSpan={2} className={r.stopped ? "wide crew-wide crew-stopped" : "sub wide crew-wide"}>
            {r.now}
          </td>
        );
      return (
        <td colSpan={2} className={notRunning(r) ? "wide crew-wide" : "wide crew-wide waiting crew-waiting"}>
          {notRunning(r) ? <IdleRow r={r} since={since} /> : r.now}
        </td>
      );
    case "paused":
    case "unreachable":
      return (
        <td
          colSpan={2}
          className={r.now === "unreachable" || r.now === "paused" ? "sub wide crew-wide" : "wide crew-wide"}
        >
          {r.now}
        </td>
      );
    default:
      return noCrewState(r);
  }
}

const cardOf = (r: CrewRow): CardRef | undefined => {
  switch (r.state) {
    case "working":
    case "waiting":
      return r.card;
    case "free":
    case "idle":
    case "paused":
    case "unreachable":
      return undefined;
  }
};

function CrewLine({
  r,
  index,
  rows,
  since,
  crewModel,
  kinds,
  openQueues,
  onToggle,
}: {
  r: CrewRow;
  index: number;
  rows: CrewRow[];
  since: number;
  crewModel?: string;
  kinds: Record<string, string>;
  openQueues: Set<string>;
  onToggle: (key: string) => void;
}) {
  const card = cardOf(r);
  const fields = modelFields(r);
  return (
    <Fragment>
      {pinned(r) && !pinned(rows[index - 1]) ? (
        <tr className="crew-filler">
          <td colSpan={4} />
        </tr>
      ) : null}
      <tr
        className={
          [pinned(r) ? "crew-session" : "", card ? kindClass(kinds[cardKey(card.repo, card.number)]) : ""]
            .filter(Boolean)
            .join(" ") || undefined
        }
        style={pinned(r) ? ({ "--pinned-up": `${rows.length - 1 - index}` } as React.CSSProperties) : undefined}
      >
        <td className="position">
          <span
            className="crew-agent"
            data-tip={r.tip}
            data-tip-title={r.position}
            data-tip-facts={agentFacts(r, crewModel, since)}
            tabIndex={0}
            role="button"
            aria-label={r.position}
          >
            {fields.queued ? (
              <button
                type="button"
                className="crew-queued-toggle"
                onClick={() => onToggle(r.key)}
                aria-expanded={openQueues.has(r.key)}
                aria-label="Show the runs waiting for the gate"
              >
                <Icon
                  name="chev"
                  className={openQueues.has(r.key) ? "i crew-i crew-queued-chev open" : "i crew-i crew-queued-chev"}
                />
              </button>
            ) : (
              <span className="crew-queued-slot" aria-hidden="true" />
            )}
            <Icon key={r.icon} name={r.icon} className={`i crew-i crew-pos-${r.icon}`} />
            {fields.providerIcon ? (
              <Icon
                key={fields.providerIcon}
                name={fields.providerIcon as IconName}
                className="i crew-i crew-provider"
              />
            ) : null}
            {fields.number ? (
              <span className="crew-number" aria-hidden="true">
                {fields.number}
              </span>
            ) : null}
            {pulsesModel(r) ? null : <ProviderMarkIcon {...modelOf(r)} crewModel={crewModel} />}
          </span>
        </td>
        <DoingCell r={r} since={since} crewModel={crewModel} openQueues={openQueues} />
        {card ? <td className="kind-col crew-kind-col" aria-hidden="true" /> : null}
        <td>{r.machine}</td>
      </tr>
    </Fragment>
  );
}

export function CrewPanel() {
  const kinds = useKinds();
  const { state } = useLive();
  const since = useSince(state?.at);
  const settled = useSettled(Boolean(state));
  const allRows = state ? crewRows(state.machines || []) : null;
  const [only, setOnly] = useState<string | null>(null);
  const machines = allRows ? [...new Set(allRows.map((r) => r.machine))] : [];
  const rows = allRows && only ? allRows.filter((r) => r.machine === only || pinned(r)) : allRows;
  const [openQueues, setOpenQueues] = useState<Set<string>>(new Set());
  const toggleQueue = (key: string) =>
    setOpenQueues((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const crewModel = typeof state?.crew_model === "string" ? state.crew_model : undefined;
  const noCrew = state ? !(state.machines || []).some((m) => isRead(m) && m.crew) : false;
  return (
    <section className="panel" id="crew">
      <PanelHead icon="bot" title="Crew">
        {machines.length > 1 ? (
          <span className="crew-machines">
            {machines.map((name) => (
              <button
                key={name}
                type="button"
                className={only === name ? "crew-machine on" : "crew-machine"}
                aria-pressed={only === name}
                onClick={() => setOnly(only === name ? null : name)}
              >
                {name}
              </button>
            ))}
          </span>
        ) : null}
      </PanelHead>
      <div className="wrap crew-rows">
        <table className={settled ? "crew settled" : "crew"}>
          <thead>
            <tr>
              <th>Agent</th>
              <th>Doing now</th>
              <th className="kind-col crew-kind-col" />
              <th>Machine</th>
            </tr>
          </thead>
          <tbody>
            {!rows ? (
              <SkelRows n={3} cols={4} />
            ) : rows.length ? (
              rows.map((r, i) => (
                <CrewLine
                  key={r.key}
                  r={r}
                  index={i}
                  rows={rows}
                  since={since}
                  crewModel={crewModel}
                  kinds={kinds}
                  openQueues={openQueues}
                  onToggle={toggleQueue}
                />
              ))
            ) : (
              <tr>
                <td colSpan={4} className="sub">
                  <SetUpNote text="No foreman on any machine." id="crew" what="the crew" />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {noCrew ? <div className="note crew-note sub">Nothing is orchestrating these agents yet.</div> : null}
    </section>
  );
}
