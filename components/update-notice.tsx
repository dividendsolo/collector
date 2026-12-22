"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { READ_INTERVALS } from "@/lib/intervals";
import { softReload } from "./data";
import { useSide } from "./side";

type Run = { phase: string; why: string; at: string };

type View = {
  available: boolean;
  served: string | null;
  latest: string | null;
  why: string;
  running: boolean;
  ready: boolean;
  run: Run | null;
};

const WHY_MAX = 240;

const short = (commit: string | null) => (commit ? commit.slice(0, 7) : "an older version");

const said = (why: string) => (why.length > WHY_MAX ? `${why.slice(0, WHY_MAX).trimEnd()}…` : why);

export function UpdateNotice() {
  const phone = useSide() === "phone";
  const [view, setView] = useState<View | null>(null);
  const [posting, setPosting] = useState(false);
  const [refused, setRefused] = useState("");
  const served = useRef<string | null>(null);
  const reloading = useRef(false);

  const read = useCallback(async () => {
    try {
      const r = await fetch("/api/update", { cache: "no-store" });
      if (!r.ok) return;
      const next = (await r.json()) as View;
      if (served.current !== null && next.served !== null && next.served !== served.current) {
        if (!reloading.current) {
          reloading.current = true;
          softReload();
        }
        return;
      }
      if (next.served !== null) served.current = next.served;
      setView(next);
    } catch {}
  }, []);

  useEffect(() => {
    read();
    const t = setInterval(read, view?.running || posting ? READ_INTERVALS.updateBusy : READ_INTERVALS.updateQuiet);
    return () => clearInterval(t);
  }, [read, view?.running, posting]);

  const update = async () => {
    setPosting(true);
    setRefused("");
    try {
      const r = await fetch("/api/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const body = (await r.json().catch(() => ({}))) as { why?: string };
      if (!r.ok) setRefused(body.why || "Collector could not start the update.");
    } catch {
      setRefused("Collector did not answer, so the update did not start.");
    }
    setPosting(false);
    await read();
  };

  const working = posting || view?.running === true;
  const failed = view?.available && view.run?.phase === "failed" ? view.run : null;
  const ready = !working && view?.ready === true;
  if (!working && !failed && view?.available !== true) return null;

  const line = working
    ? "Updating Collector. This page reloads when the new version is in."
    : ready
      ? "The new version is ready. Stop Collector and start it again to use it."
      : failed
        ? `The update failed: ${said(failed.why)}`
        : phone
          ? `A new version of Collector is out. This page runs ${short(view?.served ?? null)}. Update it on the Mac.`
          : `A new version of Collector is out. This page runs ${short(view?.served ?? null)}.`;

  return (
    <div className="update-bar" role="status">
      <p className="update-line">{line}</p>
      {working || ready || phone ? null : (
        <button className="update-button" type="button" onClick={update} disabled={posting}>
          {failed ? "Try again" : "Update"}
        </button>
      )}
      {refused ? <p className="update-refused">{said(refused)}</p> : null}
    </div>
  );
}
