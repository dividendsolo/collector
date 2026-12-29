"use client";

import { type TransitionEvent, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { isMac, securityChecks } from "@/lib/checks";
import { type ClockZone, clockTime, timeZoneOf } from "@/lib/clock";
import {
  aiToasts,
  checkToasts,
  currentFlashes,
  type Flash,
  flashToasts,
  forgetFixed,
  githubToasts,
  noticeToasts,
  type Shown,
  serviceToasts,
  sortToasts,
  subscribeFlashes,
  type Toast,
  visibleToasts,
  withLeaving,
} from "@/lib/toasts";
import { setAck, useAcks } from "./acks";
import { useAi } from "./ai";
import { useClockZone } from "./clock";
import { useLive } from "./data";
import { useServices } from "./services";

const KEY = "collector.toasts";
const EVENT = "collector-toasts";
let cache = "";
let held: Record<string, string> = {};
function dismissed(): Record<string, string> {
  const raw = typeof localStorage === "undefined" ? "{}" : localStorage.getItem(KEY) || "{}";
  if (raw !== cache) {
    cache = raw;
    try {
      const v = JSON.parse(raw);
      held = v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch {
      held = {};
    }
  }
  return held;
}
function onDismiss(cb: () => void) {
  addEventListener(EVENT, cb);
  addEventListener("storage", cb);
  return () => {
    removeEventListener(EVENT, cb);
    removeEventListener("storage", cb);
  };
}
const NONE: Record<string, string> = {};
function dismiss(key: string, state: string) {
  localStorage.setItem(KEY, JSON.stringify({ ...dismissed(), [key]: state }));
  dispatchEvent(new Event(EVENT));
}

const resetsIn = (choice: ClockZone) => (reset: number) =>
  clockTime(reset * 1000, { hour: "numeric", minute: "2-digit" }, timeZoneOf(choice));

const NO_FLASHES: Flash[] = [];

export function Toasts() {
  const services = useServices();
  const { state } = useLive();
  const zone = useClockZone();
  const gone = useSyncExternalStore(onDismiss, dismissed, () => NONE);
  const acks = useAcks();
  const { data: ai } = useAi();
  const flashes = useSyncExternalStore(subscribeFlashes, currentFlashes, () => NO_FLASHES);
  const flashed = useMemo(() => flashToasts(flashes), [flashes]);
  const machines = useMemo(
    () =>
      (state?.machines || []).map((m: any) => ({
        name: m.name,
        checks: securityChecks(m.name, m.network, isMac(m.network)),
        notices: m.notices,
      })),
    [state?.machines],
  );
  const all = useMemo(
    () =>
      state?.online === false
        ? flashed
        : [
            ...githubToasts(state?.github, resetsIn(zone)),
            ...noticeToasts(machines, acks),
            ...serviceToasts(services),
            ...checkToasts(machines),
            ...aiToasts(ai?.providers),
            ...flashed,
          ],
    [state?.online, state?.github, services, machines, acks, ai, zone, flashed],
  );
  useEffect(() => {
    if (!state) return;
    const kept = forgetFixed(gone, machines);
    if (Object.keys(kept).length !== Object.keys(gone).length) {
      localStorage.setItem(KEY, JSON.stringify(kept));
      dispatchEvent(new Event(EVENT));
    }
  }, [state, machines, gone]);
  const shown = useMemo(() => sortToasts(visibleToasts(all, gone)), [all, gone]);
  const [last, setLast] = useState<Toast[]>([]);
  const [rendered, setRendered] = useState<Shown[]>([]);
  if (last !== shown) {
    setLast(shown);
    setRendered(withLeaving(rendered, shown));
  }
  const onFaded = (t: Shown) => (e: TransitionEvent) => {
    if (e.target !== e.currentTarget || e.propertyName !== "opacity" || !t.leaving) return;
    setRendered((r) => r.filter((x) => x.key !== t.key));
  };
  if (!rendered.length) return null;
  return (
    <section className="toasts" aria-live="polite" aria-label="Alerts">
      {rendered.map((t) => (
        <div
          key={t.key}
          className={`toast ${t.level}${t.level === "warn" ? " toasts-warn" : ""}${t.noDot ? " no-dot" : ""}${t.leaving ? " leaving" : ""}`}
          role={t.level === "error" ? "alert" : "status"}
          onTransitionEnd={onFaded(t)}
        >
          {t.noDot ? null : <span className="toast-dot" />}
          <div className="toast-body">
            {t.href ? (
              <a className="toast-title plain" href={t.href}>
                {t.title}
              </a>
            ) : (
              <span className="toast-title">{t.title}</span>
            )}
            {t.text ? <div className="toast-text">{t.text}</div> : null}
          </div>
          {t.action ? (
            <a className="btn danger" href={t.action.url} target="_blank" rel="noopener">
              {t.action.label}
            </a>
          ) : null}
          {t.dismissible ? (
            <button
              className="btn ghost"
              type="button"
              onClick={() => (t.acknowledges ? setAck(t.key, true) : dismiss(t.key, t.state))}
            >
              Dismiss
            </button>
          ) : null}
        </div>
      ))}
    </section>
  );
}
