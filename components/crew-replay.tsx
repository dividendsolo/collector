"use client";

import { useEffect, useState } from "react";
import { clockTime } from "@/lib/clock";
import type { ReplayFrame, ReplayWindow } from "@/lib/crew-replay";
import { dayText } from "@/lib/format";
import { READ_INTERVALS } from "@/lib/intervals";
import { useApi } from "./data";

export const REPLAY_STEP_MS = 500;
const REPLAY_DAYS = 7;

const pad = (n: number) => String(n).padStart(2, "0");

export function lastDays(count: number, now = new Date()): string[] {
  const days: string[] = [];
  for (let back = 1; back <= count; back += 1) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    days.push(`${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`);
  }
  return days;
}

export interface ReplayState {
  data: ReplayWindow | null;
  error: Error | null;
  frame: ReplayFrame | null;
  index: number;
  done: boolean;
}

export function useReplay(day: string | null): ReplayState {
  const { data, error } = useApi<ReplayWindow>(
    day ? `/api/crew/replay?day=${encodeURIComponent(day)}` : null,
    READ_INTERVALS.crewReplay,
  );
  const [played, setPlayed] = useState<{ data: ReplayWindow; index: number } | null>(null);
  const read = data ?? null;
  const index = played && played.data === read ? played.index : 0;
  const last = read ? read.frames.length - 1 : 0;
  useEffect(() => {
    if (!read || index >= last) return;
    const timer = setTimeout(() => setPlayed({ data: read, index: index + 1 }), REPLAY_STEP_MS);
    return () => clearTimeout(timer);
  }, [read, index, last]);
  return {
    data: read,
    error: error ?? null,
    frame: read?.frames[index] ?? null,
    index,
    done: Boolean(read) && index >= last,
  };
}

function note(view: ReplayView): string {
  if (view.error) return `Could not read the run log: ${view.error.message}`;
  if (!view.data) return "Reading the run log on each machine…";
  if (view.runs === 0) return "No foreman runs on any machine that day.";
  if (view.done) return `End of the day · ${view.runs} runs replayed.`;
  return `${view.at} · run ${view.step} of ${view.total}`;
}

export interface ReplayView {
  error: Error | null;
  data: ReplayWindow | null;
  done: boolean;
  runs: number;
  at: string;
  step: number;
  total: number;
}

const viewOf = (state: ReplayState): ReplayView => ({
  error: state.error,
  data: state.data,
  done: state.done,
  runs: state.data?.runs ?? 0,
  at: state.frame ? clockTime(state.frame.at * 1000) : "",
  step: state.index + 1,
  total: state.data?.frames.length ?? 0,
});

export function ReplayPicker({
  day,
  onPick,
  state,
  now,
}: {
  day: string;
  onPick: (day: string) => void;
  state: ReplayState;
  now?: Date;
}) {
  const [days] = useState(() => lastDays(REPLAY_DAYS, now ?? new Date()));
  const view = viewOf(state);
  const missing = (view.data?.machines ?? []).filter((machine) => machine.why);
  return (
    <div className="fields crew-replay">
      <label>
        Window
        <select value={day} onChange={(e) => onPick(e.target.value)}>
          <option value="">Live</option>
          {days.map((value) => (
            <option key={value} value={value}>
              {dayText(value)}
            </option>
          ))}
        </select>
      </label>
      {day ? (
        <p className="sub wide crew-replay-note" role={view.error ? "alert" : undefined}>
          {note(view)}
          {missing.map((machine) => ` No foreman run log from ${machine.name}: ${machine.why}.`).join("")}
          {view.data?.undated ? ` ${view.data.undated} older run logs carry no date and are left out.` : ""}
          {view.data?.unplaced ? ` ${view.data.unplaced} runs found no free slot and are left out.` : ""}
        </p>
      ) : null}
    </div>
  );
}
