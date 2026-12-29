"use client";

import { useState } from "react";
import { DEBUG_PHASES, type DebugStep } from "@/lib/debug-phases";
import { READ_INTERVALS } from "@/lib/intervals";
import { PHASE_TEXT, type Phase, RESTING } from "@/lib/phase";
import { GateStep } from "./crew";
import { useApi } from "./data";
import { SetUpNote } from "./setup";
import { Icon } from "./ui";

export interface OpenFix {
  pane: string;
  card?: { repo: string; number: number };
  phase?: Phase;
  steps?: DebugStep;
  step?: string;
  state?: "working" | "waiting" | "stalled";
  since?: number;
}

export function openPaneText(open: { step?: string; state?: string }, phase?: Phase): { text: string; tone: string } {
  if (open.step && open.state) {
    if (open.state === "waiting") return { text: "Waiting for you", tone: "waiting" };
    return { text: open.step, tone: open.state };
  }
  return { text: phase ? PHASE_TEXT[phase] : "Open in tmux", tone: "working" };
}

export const openedNote = (pane: unknown): string => {
  if (pane === "thread") return "Started a new thread in T3 Code";
  if (pane === "app") return "Prompt copied to clipboard — paste it into the app";
  if (pane === "window") return "Opened in a new window";
  return "";
};

export const useFixes = () => useApi<{ fixes: Record<string, OpenFix> }>("/api/debug-fix", READ_INTERVALS.fixes);

export function DebugFix({
  debug,
  label = "Debug and fix",
  compact = false,
}: {
  debug:
    | { machine: string; id: string }
    | { triage: { repo: string; number: number } }
    | { unblock: { repo: string; number: number } }
    | { fixMain: { machine: string; repo: string } }
    | { leftover: { machine: string; repo: string; card: number } }
    | { labels: { machine: string } };
  label?: string;
  compact?: boolean;
}) {
  const { data, mutate } = useFixes();
  const key =
    "triage" in debug
      ? `triage/${debug.triage.repo}#${debug.triage.number}`
      : "unblock" in debug
        ? `unblock/${debug.unblock.repo}#${debug.unblock.number}`
        : "fixMain" in debug
          ? `main/${debug.fixMain.machine}/${debug.fixMain.repo}`
          : "leftover" in debug
            ? `leftover/${debug.leftover.machine}/${debug.leftover.repo}#${debug.leftover.card}`
            : "labels" in debug
              ? `label/${debug.labels.machine}`
              : `${debug.machine}/${debug.id}`;
  const open = data?.fixes?.[key];
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const [setUp, setSetUp] = useState("");
  const [note, setNote] = useState("");
  const click = async () => {
    setBusy(true);
    setWhy("");
    setSetUp("");
    setNote("");
    try {
      const r = await fetch("/api/debug-fix", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(debug),
      });
      const body = await r.json().catch(() => ({}));
      if (r.ok) {
        await mutate();
        setNote(openedNote(body.pane));
      } else {
        setWhy(body.why || `failed (${r.status})`);
        setSetUp(body.setUp || "");
      }
    } catch (e) {
      setWhy((e as Error).message);
    }
    setBusy(false);
  };
  const close = async () => {
    setBusy(true);
    setWhy("");
    setSetUp("");
    try {
      const r = await fetch("/api/debug-fix", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key, ...(open?.pane ? { pane: open.pane } : {}) }),
      });
      const body = await r.json().catch(() => ({}));
      if (r.ok) await mutate();
      else setWhy(body.why || `failed (${r.status})`);
    } catch (e) {
      setWhy((e as Error).message);
    }
    setBusy(false);
  };
  const whyNote = why ? (
    setUp ? (
      <SetUpNote text={why} id={setUp} what="the agent" />
    ) : (
      <span className="why">{why}</span>
    )
  ) : null;
  if (open) {
    const phase = open.phase;
    const live = openPaneText(open, phase);
    const doing = live.text;
    const gate = open.steps
      ? {
          doing: DEBUG_PHASES[open.steps.at],
          checks: [...DEBUG_PHASES],
          at: open.steps.at,
          groups: [[...DEBUG_PHASES]],
          also: [],
        }
      : null;
    const spinning = !gate && phase !== RESTING && live.tone === "working";
    return (
      <>
        {whyNote}
        <span
          className={
            live.tone === "working"
              ? "open-pane"
              : `open-pane ${live.tone}${live.tone === "waiting" ? " fixes-waiting" : ""}`
          }
          title={`The session runs in tmux pane ${open.pane}`}
        >
          {spinning ? <span className="spinner" aria-hidden="true" /> : null}
          {open.step ? (
            <span className="open-step" title={doing}>
              {doing}
            </span>
          ) : gate ? (
            <GateStep gate={gate} title="The diagnosing-bugs phases" />
          ) : (
            doing
          )}
        </span>
        <button className="btn" type="button" onClick={close} disabled={busy}>
          {busy ? "Closing…" : "Close"}
        </button>
      </>
    );
  }
  if (compact)
    return (
      <>
        {whyNote}
        {note ? <span className="open-pane">{note}</span> : null}
        <button
          className="btn icon-btn"
          type="button"
          onClick={click}
          disabled={busy}
          data-tip=""
          data-tip-title={label}
          aria-label={label}
        >
          <Icon name="wrench" />
        </button>
      </>
    );
  return (
    <>
      {whyNote}
      {note ? <span className="open-pane">{note}</span> : null}
      <button className="btn" type="button" onClick={click} disabled={busy}>
        {busy ? "Opening…" : label}
      </button>
    </>
  );
}
