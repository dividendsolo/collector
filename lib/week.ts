import { type Bucket, periodBuckets } from "./history";

export const PRIVATE = "a private project";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export interface WeekDay {
  date: string;
  count: number;
}

export interface WeekRepoRead {
  name: string;
  private: boolean;
  merged: number;
  prs: string[];
}

export interface WeekRead {
  at: number;
  key: string;
  login: string;
  contributions: number;
  days: WeekDay[];
  commits: number;
  commitRepos: number;
  prsOpened: number;
  prsMerged: number;
  cardsOpened: number;
  cardsClosed: number;
  repos: WeekRepoRead[];
  hidden: string[];
  error: string | null;
}

export interface WeekRepo {
  name: string;
  merged: number;
  prs: string[];
}

export interface WeekCard {
  key: string;
  login: string;
  range: string;
  contributions: number;
  days: WeekDay[];
  busiest: WeekDay | null;
  commits: number;
  commitRepos: number;
  prsOpened: number;
  prsMerged: number;
  cardsOpened: number;
  cardsClosed: number;
  repos: WeekRepo[];
}

const weekStart = (d: Date) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};

export const finishedWeek = (now = new Date()): Bucket => {
  const buckets = periodBuckets("weeks", now);
  const last = weekStart(now);
  const done = buckets.filter((b) => b.from < last);
  return done[done.length - 1] ?? buckets[0];
};

const parse = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export function weekDays(key: string): string[] {
  const start = parse(key);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
}

export const dayName = (date: string): string => DAYS[(parse(date).getDay() + 6) % 7];

export function weekRange(key: string): string {
  const days = weekDays(key);
  const a = parse(days[0]);
  const b = parse(days[6]);
  const left = `${MONTHS[a.getMonth()]} ${a.getDate()}${a.getFullYear() === b.getFullYear() ? "" : `, ${a.getFullYear()}`}`;
  return `${left} – ${MONTHS[b.getMonth()]} ${b.getDate()}, ${b.getFullYear()}`;
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const loosely = (name: string) =>
  name
    .split(/[-_. ]+/)
    .filter(Boolean)
    .map(escaped)
    .join("[-_. ]?");

const namesRepo = (title: string, repo: string): boolean =>
  new RegExp(loosely(repo.split("/").pop() ?? repo), "i").test(title);

export function weekCard(read: WeekRead): WeekCard {
  const hidden = new Set([...read.hidden, ...read.repos.filter((r) => r.private).map((r) => r.name)]);
  const names = [...hidden];
  const clean = (title: string) => !names.some((name) => namesRepo(title, name));
  const days = weekDays(read.key).map((date) => ({
    date,
    count: read.days.find((d) => d.date === date)?.count ?? 0,
  }));
  return {
    key: read.key,
    login: read.login,
    range: weekRange(read.key),
    contributions: read.contributions,
    days,
    busiest: days.reduce<WeekDay | null>((best, d) => (d.count > (best?.count ?? 0) ? d : best), null),
    commits: read.commits,
    commitRepos: read.commitRepos,
    prsOpened: read.prsOpened,
    prsMerged: read.prsMerged,
    cardsOpened: read.cardsOpened,
    cardsClosed: read.cardsClosed,
    repos: read.repos.map((r) => ({
      name: hidden.has(r.name) ? PRIVATE : r.name,
      merged: r.merged,
      prs: r.prs.filter(clean).slice(0, 2),
    })),
  };
}

export const weekAlt = (card: WeekCard): string =>
  [
    `Week in code, ${card.range}`,
    `${card.contributions.toLocaleString()} contributions${card.busiest ? `, busiest ${dayName(card.busiest.date)} with ${card.busiest.count.toLocaleString()}` : ""}`,
    `${card.commits.toLocaleString()} commits in ${card.commitRepos} repos`,
    `${card.prsOpened.toLocaleString()} PRs opened, ${card.prsMerged.toLocaleString()} merged`,
    `${card.cardsOpened.toLocaleString()} cards opened, ${card.cardsClosed.toLocaleString()} closed`,
  ].join(". ");
