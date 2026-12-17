export const WORK_KINDS = ["website", "web-app", "agent-crew", "other"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

export const WORK_LABELS: Record<WorkKind, string> = {
  website: "A website",
  "web-app": "A web app",
  "agent-crew": "An agent crew",
  other: "Something else",
};

export const BUDGET_RANGES = ["under-1k", "1k-5k", "5k-15k", "15k-plus", "not-sure"] as const;
export type BudgetRange = (typeof BUDGET_RANGES)[number];

export const BUDGET_LABELS: Record<BudgetRange, string> = {
  "under-1k": "Under $1,000",
  "1k-5k": "$1,000 to $5,000",
  "5k-15k": "$5,000 to $15,000",
  "15k-plus": "$15,000 or more",
  "not-sure": "Not sure yet",
};

const BUDGET_TOP: Record<BudgetRange, number | null> = {
  "under-1k": 1_000,
  "1k-5k": 5_000,
  "5k-15k": 15_000,
  "15k-plus": null,
  "not-sure": null,
};

export const DECIDERS = ["me", "my-company", "someone-else"] as const;
export type Decider = (typeof DECIDERS)[number];

export const DECIDER_LABELS: Record<Decider, string> = {
  me: "Me",
  "my-company": "My company",
  "someone-else": "Someone else",
};

export type CheckName = "what" | "budget" | "decides" | "live_by";

export type Check = {
  name: CheckName;
  state: "passed" | "flagged" | "missing";
  reason: string;
};

export type Answers = {
  what: string | null;
  budget: string | null;
  decides: string | null;
  live_by: string | null;
};

export type CheckRules = {
  minimumBudget: number;
  takes: readonly WorkKind[];
};

export const DEFAULT_CHECK_RULES: CheckRules = {
  minimumBudget: 0,
  takes: ["website", "web-app", "agent-crew"],
};

export const CHECK_QUESTIONS: Record<CheckName, string> = {
  what: "What do you want built?",
  budget: "What can you spend on it?",
  decides: "Who decides and pays?",
  live_by: "When do you need it live?",
};

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

const money = (n: number) => dollars.format(n);

const word = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");

export const workKindOf = (value: string): WorkKind | undefined => WORK_KINDS.find((k) => k === word(value));

export const rangeOf = (value: string): BudgetRange | undefined => BUDGET_RANGES.find((r) => r === word(value));

export const deciderOf = (value: string): Decider | undefined => DECIDERS.find((d) => d === word(value));

export function checkRules(raw: unknown): CheckRules {
  const given = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const minimum =
    typeof given.minimum_budget === "number" && given.minimum_budget >= 0
      ? given.minimum_budget
      : DEFAULT_CHECK_RULES.minimumBudget;
  const listed = Array.isArray(given.takes) ? given.takes : [];
  const takes: WorkKind[] = [];
  for (const value of listed) {
    const kind = typeof value === "string" ? workKindOf(value) : undefined;
    if (kind && !takes.includes(kind)) takes.push(kind);
  }
  return { minimumBudget: minimum, takes: takes.length ? takes : DEFAULT_CHECK_RULES.takes };
}

const whatCheck = (what: Answers["what"], rules: CheckRules): Check => {
  const kind = what === null ? undefined : workKindOf(what);
  if (!kind) return { name: "what", state: "missing", reason: "What: not stated" };
  const label = WORK_LABELS[kind];
  return rules.takes.includes(kind)
    ? { name: "what", state: "passed", reason: `What: ${label}` }
    : { name: "what", state: "flagged", reason: `What: ${label}, a kind of work you do not take` };
};

const budgetCheck = (budget: Answers["budget"], rules: CheckRules): Check => {
  const range = budget === null ? undefined : rangeOf(budget);
  if (!range) return { name: "budget", state: "missing", reason: "Budget: not stated" };
  const label = BUDGET_LABELS[range];
  if (range === "not-sure") return { name: "budget", state: "flagged", reason: "Budget: Not sure yet, so ask" };
  const top = BUDGET_TOP[range];
  return top !== null && top < rules.minimumBudget
    ? {
        name: "budget",
        state: "flagged",
        reason: `Budget: ${label}, under your ${money(rules.minimumBudget)} minimum`,
      }
    : { name: "budget", state: "passed", reason: `Budget: ${label}` };
};

const decidesCheck = (decides: Answers["decides"]): Check => {
  const decider = decides === null ? undefined : deciderOf(decides);
  if (!decider) return { name: "decides", state: "missing", reason: "Who decides: not stated" };
  const label = DECIDER_LABELS[decider];
  return decider === "someone-else"
    ? { name: "decides", state: "flagged", reason: "Who decides: Someone else, so ask who signs" }
    : { name: "decides", state: "passed", reason: `Who decides: ${label}` };
};

const liveByCheck = (liveBy: Answers["live_by"], today: string): Check => {
  if (!liveBy) return { name: "live_by", state: "missing", reason: "Live by: not stated" };
  return liveBy < today
    ? { name: "live_by", state: "flagged", reason: `Live by: ${liveBy} has passed` }
    : { name: "live_by", state: "passed", reason: `Live by: ${liveBy}` };
};

export function checksOf(answers: Answers, rules: CheckRules, today: string): Check[] {
  return [
    whatCheck(answers.what, rules),
    budgetCheck(answers.budget, rules),
    decidesCheck(answers.decides),
    liveByCheck(answers.live_by, today),
  ];
}

export function checkBadge(checks: Check[]): string {
  const flags = checks.filter((c) => c.state === "flagged").length;
  const missing = checks.filter((c) => c.state === "missing").length;
  const parts = [flags ? `${flags} flag${flags === 1 ? "" : "s"}` : "", missing ? `${missing} missing` : ""];
  return parts.filter(Boolean).join(", ") || "Qualified";
}

export function checkTone(checks: Check[]): "ok" | "flag" | "missing" {
  if (checks.some((c) => c.state === "flagged")) return "flag";
  return checks.some((c) => c.state === "missing") ? "missing" : "ok";
}

export const localDay = (at: Date): string =>
  `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
