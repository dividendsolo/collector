import { clockTimeZone, dateTime } from "./clock";

export const roastDay = (created: number, timeZone?: string) =>
  dateTime(created, { month: "short", day: "numeric" }, timeZone ?? clockTimeZone());

export type RoastBand = "bad" | "warn" | "good";

export const roastBand = (score: number): RoastBand => (score < 60 ? "bad" : score < 80 ? "warn" : "good");
