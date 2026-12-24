export interface Brief {
  machine: string;
  file: string;
  brief: string | null;
  subject: string | null;
  sent_at: string | null;
  read: boolean;
  archived: boolean;
  walk?: boolean;
}

export interface BriefMarks {
  read: string[];
  archived: string[];
  done: Record<string, number[]>;
}

export const keyOf = (brief: Pick<Brief, "machine" | "file">) => `${brief.machine}/${brief.file}`;

export const emptyBriefMarks = (): BriefMarks => ({ read: [], archived: [], done: {} });

export const isBriefItem = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

export const briefItems = (v: unknown): number[] =>
  [...new Set(Array.isArray(v) ? v.filter(isBriefItem) : [])].sort((a, b) => a - b);

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : []);

export const cleanBriefMarks = (v: unknown): BriefMarks => {
  const raw = (v ?? {}) as Partial<BriefMarks>;
  const done: Record<string, number[]> = {};
  if (raw.done && typeof raw.done === "object" && !Array.isArray(raw.done)) {
    for (const [key, list] of Object.entries(raw.done)) {
      const kept = briefItems(list);
      if (kept.length) done[key] = kept;
    }
  }
  return {
    read: [...new Set(strings(raw.read))],
    archived: [...new Set(strings(raw.archived))],
    done,
  };
};

const ISO_DAY = /\b(\d{4})-(\d{2})-(\d{2})(?!\d)/;

export const subjectDay = (subject: string | null | undefined): string | null => {
  const found = subject?.match(ISO_DAY);
  if (!found) return null;
  const day = `${found[1]}-${found[2]}-${found[3]}`;
  const at = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== day ? null : day;
};

export const isBriefFile = (file: unknown): file is string =>
  typeof file === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*\.md$/.test(file);

const byFile = (a: Brief, b: Brief) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0);

export const inbox = (briefs: Brief[]) => briefs.filter((b) => !b.archived).sort(byFile);

export const archived = (briefs: Brief[]) =>
  briefs
    .filter((b) => b.archived)
    .sort(byFile)
    .reverse();

export const ALL_FILTER = "all";

export type BriefFilter = string;

export interface BriefFilterOption {
  key: string;
  label: string;
}

export interface BriefConfig {
  name: string;
  skill?: string;
  filter?: boolean;
}

const briefEntries = (briefs: unknown): BriefConfig[] =>
  (Array.isArray(briefs) ? briefs : []).filter(
    (b): b is BriefConfig =>
      Boolean(b) &&
      typeof b === "object" &&
      !Array.isArray(b) &&
      typeof (b as BriefConfig).name === "string" &&
      (b as BriefConfig).name.trim() !== "" &&
      ((b as BriefConfig).skill == null || typeof (b as BriefConfig).skill === "string"),
  );

export const briefFilters = (briefs: unknown): BriefFilterOption[] => [
  { key: ALL_FILTER, label: "All" },
  ...briefEntries(briefs)
    .filter((b) => b.filter !== false)
    .map((b) => ({ key: b.name, label: b.name })),
];

export const filterInbox = (briefs: Brief[], filter: BriefFilter): Brief[] =>
  filter === ALL_FILTER ? briefs : briefs.filter((b) => b.brief === filter).reverse();

export const filterCounts = (briefs: Brief[], filters: BriefFilterOption[]): Record<string, number> =>
  Object.fromEntries(filters.map((f) => [f.key, filterInbox(briefs, f.key).length]));

export const briefAfter = (shown: Brief[], open: Pick<Brief, "machine" | "file">): Brief | null => {
  const at = shown.findIndex((b) => keyOf(b) === keyOf(open));
  return at < 0 ? null : (shown[at + 1] ?? null);
};

const FILTER_KEY = "collector.briefs.filter";

type KeyStore = Pick<Storage, "getItem" | "setItem">;

export function savedFilter(store: KeyStore | undefined, filters: BriefFilterOption[]): BriefFilter {
  const v = store?.getItem(FILTER_KEY);
  return filters.some((f) => f.key === v) ? (v as string) : ALL_FILTER;
}

export function keepFilter(filter: BriefFilter, store: KeyStore | undefined) {
  store?.setItem(FILTER_KEY, filter);
}

export const walkSkill = (brief: string | null | undefined, briefs: BriefConfig[] | undefined): string | null => {
  if (!brief || !Array.isArray(briefs)) return null;
  const skill = briefs.find((b) => b?.name === brief)?.skill;
  return typeof skill === "string" && skill.trim() ? skill : null;
};

export const walkKey = (machine: string, file: string) => `walk/${machine}/${file}`;

export const walkPrompt = (skill: string, machine: string, file: string, agent?: string) =>
  `${agent === "claude" ? "/" : "/skill:"}${skill} Walk this Brief instead of the oldest: curl -s 'http://127.0.0.1:4000/api/brief?machine=${machine}&file=${file}'`;
