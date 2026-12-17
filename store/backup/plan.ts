export const DAILY_KEEP = 30;

export const HOURLY_WINDOW_MS = 24 * 60 * 60 * 1000;

export const ATTACHMENT_PREFIX = "cards/files/";

const DAILY_KEY = /^cards\/(\d{4}-\d{2}-\d{2})\/(?:cards\.db|manifest\.json)$/;

const pad = (value: number): string => String(value).padStart(2, "0");

export const utcDay = (at: Date): string =>
  `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`;

export const utcHour = (at: Date): string => `${utcDay(at)}T${pad(at.getUTCHours())}`;

export const databaseKey = (day: string): string => `cards/${day}/cards.db`;

export const manifestKey = (day: string): string => `cards/${day}/manifest.json`;

export const attachmentKey = (relativePath: string): string => `${ATTACHMENT_PREFIX}${relativePath}`;

export const hourlyName = (at: Date): string => `cards-${utcHour(at)}.db`;

export const snapshotDay = (key: string): string | null => key.match(DAILY_KEY)?.[1] ?? null;

export const dailyDays = (keys: string[]): string[] => {
  const days = new Set<string>();
  for (const key of keys) {
    const day = snapshotDay(key);
    if (day) days.add(day);
  }
  return [...days].sort().reverse();
};

export const staleDaily = (keys: string[], keep: number = DAILY_KEEP): string[] => {
  const days = new Set(dailyDays(keys).slice(keep));
  return keys.filter((key) => {
    const day = snapshotDay(key);
    return day !== null && days.has(day);
  });
};

export const staleHourly = (
  files: { name: string; modified: number }[],
  now: number,
  windowMs: number = HOURLY_WINDOW_MS,
): string[] => files.filter((file) => now - file.modified > windowMs).map((file) => file.name);
