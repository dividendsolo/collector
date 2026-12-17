const REPO = /^[a-z0-9][a-z0-9._-]*$/i;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export const isReviewRepo = (repo: unknown): repo is string => typeof repo === "string" && REPO.test(repo);

export function isReviewDay(day: unknown): day is string {
  const parts = typeof day === "string" ? DAY.exec(day) : null;
  if (!parts) return false;
  const [, year, month, date] = parts;
  const at = new Date(Date.UTC(Number(year), Number(month) - 1, Number(date)));
  return at.toISOString().slice(0, 10) === day;
}
