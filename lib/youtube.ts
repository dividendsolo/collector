import { weekOf } from "./history";

export interface YoutubeWeek {
  week: string;
  views: number;
  minutes: number;
  subscribers: number;
  likes: number;
  comments: number;
  partial: boolean;
}

export interface YoutubeRead {
  weeks: YoutubeWeek[];
  error?: string;
  unset?: true;
}

export const YOUTUBE_METRICS = ["views", "minutes", "subscribers", "likes", "comments"] as const;

export type YoutubeMetric = (typeof YOUTUBE_METRICS)[number];

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const shiftDay = (day: string, days: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const emptyWeek = (week: string): YoutubeWeek => ({
  week,
  views: 0,
  likes: 0,
  minutes: 0,
  comments: 0,
  subscribers: 0,
  partial: false,
});

export function youtubeWeeks(rows: unknown): YoutubeWeek[] {
  if (!Array.isArray(rows)) return [];
  const byWeek = new Map<string, YoutubeWeek>();
  let newest = "";
  let oldest = "";
  for (const row of rows) {
    const day = typeof row?.day === "string" ? row.day.slice(0, 10) : "";
    if (!DAY.test(day)) continue;
    const week = weekOf(day);
    const was = byWeek.get(week) ?? emptyWeek(week);
    for (const metric of YOUTUBE_METRICS) was[metric] += Number(row?.[metric]) || 0;
    byWeek.set(week, was);
    if (day > newest) newest = day;
    if (!oldest || day < oldest) oldest = day;
  }
  if (!byWeek.size) return [];
  const keys = [...byWeek.keys()].sort();
  const weeks: YoutubeWeek[] = [];
  for (let week = keys[0]; week <= keys[keys.length - 1]; week = shiftDay(week, 7))
    weeks.push(byWeek.get(week) ?? emptyWeek(week));
  weeks[0].partial = oldest > weeks[0].week;
  const last = weeks[weeks.length - 1];
  last.partial = shiftDay(last.week, 6) > newest;
  return weeks;
}

export const youtubeTotal = (weeks: YoutubeWeek[], metric: YoutubeMetric): number =>
  weeks.reduce((total, week) => total + week[metric], 0);
