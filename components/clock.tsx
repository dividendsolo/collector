"use client";

import { useEffect, useSyncExternalStore } from "react";
import { type ClockZone, clockZone, savedClockZone, setClockZone, subscribeClock, zoneAbbr } from "@/lib/clock";

export function useClockZone(): ClockZone {
  const zone = useSyncExternalStore(subscribeClock, clockZone, (): ClockZone => "local");
  useEffect(() => {
    setClockZone(savedClockZone());
  }, []);
  return zone;
}

export function ClockToggle() {
  const zone = useClockZone();
  const local = zoneAbbr();
  return (
    <div className="seg" id="clock" role="group" aria-label="Time zone">
      <button
        type="button"
        aria-pressed={zone === "local"}
        title={`Clock times in your own zone (${local})`}
        onClick={() => setClockZone("local")}
      >
        {local}
      </button>
      <button
        type="button"
        aria-pressed={zone === "utc"}
        title="Clock times in UTC"
        onClick={() => setClockZone("utc")}
      >
        UTC
      </button>
    </div>
  );
}
