const pad = (n: number) => String(n).padStart(2, "0");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const PERIODS = ["days", "weeks", "months"] as const;

export type Period = (typeof PERIODS)[number];

export const PERIOD_SPAN: Record<Period, number> = { days: 30, weeks: 12, months: 12 };

export const PERIOD_TITLE: Record<Period, string> = { days: "Days", weeks: "Weeks", months: "Months" };

export const PERIOD_WINDOW: Record<Period, string> = {
  days: "the last 30 days",
  weeks: "the last 12 weeks",
  months: "the last 12 months",
};

export interface Bucket {
  key: string;
  from: Date;
  to: Date;
}

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

const dayEnd = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59);

const weekStart = (d: Date) => {
  const x = dayStart(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};

const weekEnd = (d: Date) => {
  const x = weekStart(d);
  x.setDate(x.getDate() + 6);
  return dayEnd(x);
};

const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);

const monthEnd = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59);

const STARTS: Record<Period, (d: Date) => Date> = { days: dayStart, weeks: weekStart, months: monthStart };

const ENDS: Record<Period, (d: Date) => Date> = { days: dayEnd, weeks: weekEnd, months: monthEnd };

const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const ym = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

export function bucketOf(period: Period, when: Date): string {
  if (period === "days") return ymd(when);
  if (period === "weeks") return ymd(weekStart(when));
  return ym(when);
}

export function weekOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export function periodBuckets(period: Period, now = new Date()): Bucket[] {
  const last = STARTS[period](now);
  const buckets: Bucket[] = [];
  for (let i = PERIOD_SPAN[period] - 1; i >= 0; i--) {
    const from = new Date(last);
    if (period === "days") from.setDate(from.getDate() - i);
    else if (period === "weeks") from.setDate(from.getDate() - i * 7);
    else from.setMonth(from.getMonth() - i);
    buckets.push({ key: bucketOf(period, from), from, to: ENDS[period](from) });
  }
  return buckets;
}

export interface Count {
  key: string;
  count: number;
}

export function bucketCounts(period: Period, times: string[], now = new Date()): Count[] {
  const buckets = periodBuckets(period, now);
  const counts = new Map(buckets.map((b) => [b.key, 0]));
  for (const t of times) {
    const key = bucketOf(period, new Date(t));
    if (counts.has(key)) counts.set(key, (counts.get(key) as number) + 1);
  }
  return buckets.map((b) => ({ key: b.key, count: counts.get(b.key) as number }));
}

export const inWindow = (period: Period, when: Date, now = new Date()) =>
  bucketOf(period, when) >= periodBuckets(period, now)[0].key;

const WORDS: Record<Period, [string, string]> = {
  days: ["Today", "yesterday"],
  weeks: ["This week", "last week"],
  months: ["This month", "last month"],
};

export function changeText(period: Period, counts: number[]): string {
  const current = counts[counts.length - 1] ?? 0;
  const previous = counts[counts.length - 2] ?? 0;
  const delta = current - previous;
  const change = delta === 0 ? "no change" : `${delta > 0 ? "+" : ""}${delta.toLocaleString()}`;
  const [thisWord, lastWord] = WORDS[period];
  return `${thisWord} ${current.toLocaleString()}, ${lastWord} ${previous.toLocaleString()}, ${change}`;
}

export function bucketLabel(period: Period, key: string): string {
  const month = MONTHS[Number(key.slice(5, 7)) - 1];
  if (period === "months") return `${month} ${key.slice(0, 4)}`;
  const day = Number(key.slice(8, 10));
  return period === "weeks" ? `Week of ${month} ${day}` : `${month} ${day}`;
}

export const bucketTick = (period: Period, key: string) => (period === "months" ? key : key.slice(5));
