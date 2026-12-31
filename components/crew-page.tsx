"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  type CardRef,
  type CrewExit,
  type CrewHandoff,
  type CrewRow,
  crewChanges,
  crewFigures,
  crewRows,
  foremanFigureKey,
  type HandoffFlight,
  handoffFlights,
  type IdleCrewRow,
  landExit,
  landFlight,
  leavingRows,
  ticking,
  type WaitingCrewRow,
  type WorkingCrewRow,
} from "@/lib/crew";
import { useSince } from "./crew";
import { BuilderFigure, ForemanFigure, ReviewerFigure, VerifyFigure } from "./crew-figure";
import { ReplayPicker, useReplay } from "./crew-replay";
import { useLive } from "./data";
import { RepoCard } from "./repo-mark";
import { PanelHead } from "./ui";

const FIGURES = {
  builder: BuilderFigure,
  reviewer: ReviewerFigure,
  verify: VerifyFigure,
  foreman: ForemanFigure,
};

const reducesMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function figureIn(floor: HTMLElement | null, key: string): HTMLElement | null {
  if (!floor) return null;
  for (const figure of floor.querySelectorAll<HTMLElement>("[data-figure-key]"))
    if (figure.dataset.figureKey === key) return figure;
  return null;
}

function centreIn(element: HTMLElement, floor: DOMRect) {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2 - floor.left, y: box.top + box.height / 2 - floor.top };
}

export function HandoffDots({
  floor,
  batch,
  dots,
  onArrive,
}: {
  floor: React.RefObject<HTMLDivElement | null>;
  batch: number;
  dots: { key: string; from: string; delay: number }[];
  onArrive: (key: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = floor.current?.getBoundingClientRect();
    if (!box) return;
    for (const node of host.current?.childNodes ?? []) {
      if (!(node instanceof HTMLElement) || node.dataset.placed === "1") continue;
      const to = figureIn(floor.current, node.dataset.to ?? "");
      const from = figureIn(floor.current, node.dataset.from ?? "");
      if (!to || !from) {
        onArrive(node.dataset.to ?? "");
        continue;
      }
      const start = centreIn(from, box);
      const end = centreIn(to, box);
      node.style.setProperty("--handoff-x1", `${start.x}px`);
      node.style.setProperty("--handoff-y1", `${start.y}px`);
      node.style.setProperty("--handoff-x2", `${end.x}px`);
      node.style.setProperty("--handoff-y2", `${end.y}px`);
      node.dataset.placed = "1";
    }
  });
  return (
    <div className="crew-dots" ref={host} aria-hidden="true">
      {dots.map((dot) => (
        <span
          key={`${batch}:${dot.key}`}
          className="crew-dot"
          data-from={dot.from}
          data-to={dot.key}
          style={{ "--handoff-delay": `${dot.delay}ms` } as React.CSSProperties}
          onAnimationEnd={() => onArrive(dot.key)}
        />
      ))}
    </div>
  );
}

const noSuchState = (state: never): never => {
  throw new Error(`unexpected crew state: ${String(state)}`);
};

const cardOf = (row: CrewRow): CardRef | undefined => {
  switch (row.state) {
    case "working":
    case "waiting":
      return row.card;
    case "free":
    case "idle":
    case "paused":
    case "unreachable":
      return undefined;
  }
};

const secondsOf = (row: CrewRow): number => {
  switch (row.state) {
    case "working":
    case "waiting":
      return row.seconds ?? 0;
    case "free":
    case "idle":
    case "paused":
    case "unreachable":
      return 0;
  }
};

function factsOf(row: CrewRow): [string, string][] {
  const facts: [string, string][] = [["Machine", row.machine]];
  switch (row.state) {
    case "working":
    case "waiting":
      if (row.profile) facts.push(["Profile", row.profile]);
      return facts;
    case "free":
      return facts;
    case "idle":
      if (row.calm || row.stopped) facts.push(["Status", row.now]);
      else
        facts.push(
          row.next ? [row.position === "waiting crew" ? "Next scan" : "Next run", row.next] : ["Status", "not running"],
        );
      return facts;
    case "paused":
      if (row.profile) facts.push(["Profile", row.profile]);
      facts.push(["Status", "paused"]);
      return facts;
    case "unreachable":
      facts.push(["Status", "unreachable"], ["Reason", row.reason]);
      return facts;
    default:
      return noSuchState(row);
  }
}

function noteOf(row: CrewRow, state: CrewRow["state"] = row.state): string {
  switch (state) {
    case "free":
      return "free";
    case "unreachable":
      return "unreachable";
    case "paused":
      return "paused";
    case "working":
    case "waiting":
    case "idle":
      return row.now;
    default:
      return noSuchState(state);
  }
}

export function CrewFigure({
  row,
  since,
  handoff,
  exit,
  onLeft,
}: {
  row: CrewRow;
  since: number;
  handoff?: CrewHandoff;
  exit?: CrewExit;
  onLeft?: (key: string) => void;
}) {
  const Art = FIGURES[row.figure];
  const card = handoff ? handoff.previous : (cardOf(row) ?? null);
  const state: CrewRow["state"] = handoff && !handoff.previous ? "free" : row.state;
  const note = noteOf(row, state);
  return (
    <div
      className={`crew-figure crew-page-crew-figure ${state}`}
      data-state={state}
      data-figure-key={row.key}
      data-tip={row.tip}
      data-tip-title={row.position}
      data-tip-facts={JSON.stringify(factsOf(row))}
      role="group"
      tabIndex={0}
      aria-label={`${row.position}, ${card ? `${card.repo} ${card.number}` : note}`}
    >
      <span className="crew-figure-art">
        <Art />
      </span>
      <span className="crew-figure-name">{row.position}</span>
      {exit ? (
        <span className="crew-out" onAnimationEnd={() => onLeft?.(row.key)}>
          <RepoCard repo={exit.card.repo} number={exit.card.number} />
        </span>
      ) : card ? (
        <>
          <RepoCard repo={card.repo} number={card.number} />
          {handoff ? null : <span className="crew-figure-note">{ticking(secondsOf(row), since)}</span>}
        </>
      ) : (
        <span className="crew-figure-note">{note}</span>
      )}
    </div>
  );
}

export function CrewFloor({ machines, since }: { machines: any[] | null; since: number }) {
  const floor = useRef<HTMLDivElement>(null);
  const rows = machines ? crewRows(machines) : null;
  const [compared, setCompared] = useState<any[] | null>(null);
  const [handoffs, setHandoffs] = useState<HandoffFlight[]>([]);
  const [exits, setExits] = useState<CrewExit[]>([]);
  const [batch, setBatch] = useState(0);
  const figures = rows ? crewFigures(leavingRows(rows, exits)) : null;
  if (machines && machines !== compared) {
    const found = crewChanges(compared, machines);
    const still = reducesMotion();
    const carried = still ? [] : found.handoffs.filter((handoff) => foremanFigureKey(figures ?? [], handoff.machine));
    setCompared(machines);
    setExits(still ? [] : found.exits);
    if (carried.length) {
      setHandoffs(handoffFlights(carried));
      setBatch((count) => count + 1);
    } else {
      setHandoffs([]);
    }
  }
  const arrive = useCallback((key: string) => setHandoffs((held) => landFlight(held, key)), []);
  const left = useCallback((key: string) => setExits((leaving) => landExit(leaving, key)), []);
  const dots = handoffs.flatMap((handoff) => {
    const from = figures ? foremanFigureKey(figures, handoff.machine) : null;
    return from ? [{ key: handoff.key, from, delay: handoff.delay }] : [];
  });
  return figures === null ? (
    <div className="crew-floor">
      {[0, 1, 2, 3].map((i) => (
        <div className="crew-figure crew-page-crew-figure" key={i}>
          <span className="skel short" />
        </div>
      ))}
    </div>
  ) : figures.length ? (
    <div className="crew-floor" ref={floor}>
      {figures.map((row) => (
        <CrewFigure
          key={row.key}
          row={row}
          since={since}
          handoff={handoffs.find((handoff) => handoff.key === row.key)}
          exit={exits.find((exit) => exit.key === row.key)}
          onLeft={left}
        />
      ))}
      {dots.length ? <HandoffDots floor={floor} batch={batch} dots={dots} onArrive={arrive} /> : null}
    </div>
  ) : (
    <div className="soon">No foreman on any machine.</div>
  );
}

export function CrewPage() {
  const { state } = useLive();
  const since = useSince(state?.at);
  const [day, setDay] = useState("");
  const replay = useReplay(day || null);
  const live = state && Array.isArray(state.machines) ? state.machines : null;
  return (
    <div className="page">
      <section className="panel">
        <PanelHead icon="crew" title="Crew" />
        <ReplayPicker day={day} onPick={setDay} state={replay} />
        <CrewFloor
          key={day || "live"}
          machines={day ? (replay.frame?.machines ?? null) : live}
          since={day ? 0 : since}
        />
      </section>
    </div>
  );
}
