import { roastDay } from "./roast";

export interface TeardownFix {
  fix: string;
  tag: string;
}

export interface FullRoast {
  url: string;
  at: number;
  score?: number | null;
  after?: number | null;
  fixes?: TeardownFix[];
}

function outOf100(m: RegExpExecArray | null): number | null {
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 0 && n <= 100 ? n : null;
}

export const teardownScore = (text: string) => outOf100(/(?<!fixes:\s*)\bScore:\s*(\d{1,3})\s*\/\s*100/i.exec(text));

export const teardownScoreAfter = (text: string) =>
  outOf100(/Score after the top 3 fixes:\s*(\d{1,3})\s*\/\s*100/i.exec(text));

const FIX_LIST = /^#{2,3}\s+Prioriti[sz]ed fix list\s*$/im;
const ITEM = /^\s*\d+\.\s+(.*)$/;
const TAGS = /^(?:\*\*)?((?:\[[^\]]+\]\s*)+)(?:\*\*)?\s*/;

const tagText = (raw: string) =>
  [...raw.matchAll(/\[([^\]]+)\]/g)]
    .flatMap((m) => m[1].split(" / "))
    .map((t) => t.trim())
    .map((t) => (/^\d/.test(t) ? `~${t}` : t))
    .join(" · ");

export function teardownFixes(text: string, count = 3): TeardownFix[] {
  const at = FIX_LIST.exec(text);
  if (!at) return [];
  const out: TeardownFix[] = [];
  for (const line of text.slice(at.index + at[0].length).split("\n")) {
    if (/^#{1,3}\s/.test(line)) break;
    const item = ITEM.exec(line);
    if (!item) continue;
    const tags = TAGS.exec(item[1]);
    const tag = tags ? tagText(tags[1]) : "";
    const fix = (tags ? item[1].slice(tags[0].length) : item[1]).replace(/\*\*/g, "").trim();
    if (fix) out.push({ fix: fix.slice(0, 400), tag });
    if (out.length === count) break;
  }
  return out;
}

export const fullRoastHref = (url: string) => `#/roast/${encodeURIComponent(url)}`;

export const fullRoastText = (at: number, timeZone?: string) => `Full teardown · ${roastDay(at, timeZone)}`;

export const roastDayText = (full: FullRoast, timeZone?: string) => `(${roastDay(full.at, timeZone)})`;
