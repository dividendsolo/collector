import { type ChannelReport, type ChannelSource, SOURCES } from "../channels";
import { weekOf } from "../history";
import { addDays, analyticsSources, dayIn } from "./analytics";
import { swr } from "./cache";
import { joinReports, readChannelRange, sourceZone } from "./channels";

export type ImpressionWeek = { week: string; impressions: number; bySite: Record<string, number> };
export type Impressions = { weeks: ImpressionWeek[]; from: string; through: string | null };

const WEEKS_BACK = 13;

export const quarterRange = (today: string) => ({ from: addDays(weekOf(today), -7 * WEEKS_BACK), to: today });

const COUNTED: ChannelSource[] = SOURCES.filter((source) => source !== "google-ai");

function sharedSpan(report: ChannelReport): { from: string; through: string | null } {
  let from = report.from;
  let through: string | null = null;
  for (const source of COUNTED) {
    const days = report.days.filter((d) => d.source === source).map((d) => d.day);
    if (!days.length) continue;
    days.sort();
    const last = days[days.length - 1];
    if (weekOf(days[0]) > from) from = days[0];
    if (through === null || last < through) through = last;
  }
  return { from, through };
}

export function impressionWeeks(report: ChannelReport): Impressions {
  const byWeek = new Map<string, ImpressionWeek>();
  for (const { source, site, day, impressions } of report.days) {
    if (!COUNTED.includes(source)) continue;
    const week = weekOf(day);
    const was = byWeek.get(week) ?? { week, impressions: 0, bySite: {} };
    was.impressions += impressions;
    was.bySite[site] = (was.bySite[site] ?? 0) + impressions;
    byWeek.set(week, was);
  }
  return {
    weeks: [...byWeek.values()].sort((a, b) => a.week.localeCompare(b.week)),
    ...sharedSpan(report),
  };
}

const cache = swr<Impressions>("impressions:weekly", 600_000, async () =>
  impressionWeeks(
    joinReports(
      await Promise.all(
        analyticsSources().map((s) => readChannelRange(s, quarterRange(dayIn(sourceZone(s), new Date())))),
      ),
    ),
  ),
);

export const impressions = () => cache.get();
