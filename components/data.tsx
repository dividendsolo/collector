"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import useSWR from "swr";
import { READ_INTERVALS } from "@/lib/intervals";
import type { view as boardView } from "@/lib/server/board";
import type { state as readState } from "@/lib/server/state";
import { downText, markUpdating, updating } from "@/lib/updating";
import { KindsContext } from "./kinds-context";

const NO_KINDS: Record<string, string> = {};

export type LiveState = Awaited<ReturnType<typeof readState>>;

type BoardView = ReturnType<typeof boardView>;
export type LiveBoard = Pick<BoardView, "tickets" | "work" | "kinds"> & { store: BoardView["store"] };

export const fetcher = async (url: string) => {
  const r = await fetch(url, { cache: "no-store" });
  if (r.ok) return r.json();
  const body = await r.json().catch(() => null);
  throw new Error(typeof body?.why === "string" && body.why ? body.why : `HTTP ${r.status}`);
};

export function useApi<T = unknown>(url: string | null, every: number = READ_INTERVALS.apiDefault) {
  return useSWR<T>(url, fetcher, { refreshInterval: every, revalidateOnFocus: false, dedupingInterval: 2_000 });
}

export interface Live {
  state: LiveState | null;
  at: number | null;
  down: string | null;
  liveClass: string;
  tick: () => void;
  board: LiveBoard | null;
}

const LiveContext = createContext<Live | null>(null);
export const useLive = () => useContext(LiveContext) as Live;

export function softReload() {
  sessionStorage.setItem("collector.fade-in", "1");
  document.body.classList.add("fade-out");
  setTimeout(() => location.reload(), 160);
}

export function LiveProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LiveState | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [down, setDown] = useState<string | null>(null);
  const [liveClass, setLiveClass] = useState("live");
  const [board, setBoard] = useState<Live["board"]>(null);

  const tick = useCallback(async () => {
    try {
      const r = await fetch("/api/state", { cache: "no-store" });
      const d = await r.json();
      setState(d);
      setAt(typeof d.at === "number" ? d.at : null);
      setDown(null);
      setLiveClass("live");
    } catch (e) {
      setDown(downText(e));
      setLiveClass(updating() ? "live busy" : "live down");
    }
  }, []);

  useEffect(() => {
    tick();
    const t = setInterval(tick, READ_INTERVALS.state);
    return () => clearInterval(t);
  }, [tick]);

  useEffect(() => {
    const es = new EventSource("/api/events");
    es.addEventListener("board", (e) => {
      const v = JSON.parse((e as MessageEvent).data);
      setBoard({ tickets: v.tickets, work: v.work, kinds: v.kinds || {}, store: v.store ?? null });
    });
    es.addEventListener("restarting", () => markUpdating());
    return () => es.close();
  }, []);

  useEffect(() => {
    if (sessionStorage.getItem("collector.fade-in") !== "1") return;
    sessionStorage.removeItem("collector.fade-in");
    document.documentElement.classList.remove("fading-in");
    document.body.classList.add("fade-in");
    const t = setTimeout(() => document.body.classList.remove("fade-in"), 300);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    let seen: string | null = null;
    const t = setInterval(async () => {
      try {
        const v = await (await fetch("/api/version", { cache: "no-store" })).text();
        if (seen && v !== seen) softReload();
        seen = v;
      } catch {}
    }, READ_INTERVALS.version);
    return () => clearInterval(t);
  }, []);

  return (
    <LiveContext.Provider value={{ state, at, down, liveClass, tick, board }}>
      <KindsContext.Provider value={board?.kinds ?? NO_KINDS}>{children}</KindsContext.Provider>
    </LiveContext.Provider>
  );
}
