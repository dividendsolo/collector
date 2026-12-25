import { type ChannelReport, throughDay } from "../channels";
import { weekOf } from "../history";
import { addDays, analyticsSources, dayIn } from "./analytics";
import { swr } from "./cache";
import { joinReports, readChannelRange, sourceZone } from "./channels";

export type ImpressionWeek = { week: string; impressions: number; bySite: Record<string, number> };
export type Impressions = { weeks: ImpressionWeek[]; from: string; through: string | null };

const WEEKS_BACK = 13;

export const quarterRange = (today: string) => ({ from: addDays(weekOf(today), -7 * WEEKS_BACK), to: today });

export function impressionWeeks(report: ChannelReport): Impressions {
  const byWeek = new Map<string, ImpressionWeek>();
  for (const { source, site, day, impressions } of report.days) {
    if (source !== "google") continue;
    const week = weekOf(day);
    const was = byWeek.get(week) ?? { week, impressions: 0, bySite: {} };
    was.impressions += impressions;
    was.bySite[site] = (was.bySite[site] ?? 0) + impressions;
    byWeek.set(week, was);
  }
  return {
    weeks: [...byWeek.values()].sort((a, b) => a.week.localeCompare(b.week)),
    from: report.from,
    through: throughDay(report, "google"),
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
