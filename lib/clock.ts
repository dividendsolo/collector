export type ClockZone = "local" | "utc";

export type When = string | number | Date | null | undefined;

export const CLOCK_KEY = "collector.clock";

let zone: ClockZone = "local";
const listeners = new Set<() => void>();

export const isClockZone = (value: unknown): value is ClockZone => value === "local" || value === "utc";

export const timeZoneOf = (choice: ClockZone): string | undefined => (choice === "utc" ? "UTC" : undefined);

export const clockZone = (): ClockZone => zone;

export const clockTimeZone = (): string | undefined => timeZoneOf(zone);

export function setClockZone(next: ClockZone): void {
  if (next === zone) return;
  zone = next;
  if (typeof localStorage !== "undefined") localStorage.setItem(CLOCK_KEY, next);
  for (const listener of listeners) listener();
}

export function subscribeClock(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function savedClockZone(): ClockZone {
  if (typeof localStorage === "undefined") return "local";
  const saved = localStorage.getItem(CLOCK_KEY);
  return isClockZone(saved) ? saved : "local";
}

export function zoneAbbr(at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZoneName: "short" }).formatToParts(at);
  return parts.find((p) => p.type === "timeZoneName")?.value ?? "UTC";
}

export function dateTime(
  at: When,
  opts: Intl.DateTimeFormatOptions = {},
  tz: string | undefined = clockTimeZone(),
): string {
  const t = at instanceof Date ? at : new Date(at ?? NaN);
  if (Number.isNaN(t.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", tz ? { ...opts, timeZone: tz } : opts).format(t);
}

export const clockTime = (
  at: When,
  opts: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" },
  tz?: string,
) => dateTime(at, opts, tz);

export const clockDateTime = (
  at: When,
  opts: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" },
  tz?: string,
) => dateTime(at, opts, tz);

export const clockDay = (
  at: When,
  opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" },
  tz?: string,
) => dateTime(at, opts, tz);
