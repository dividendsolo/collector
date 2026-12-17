import { calendarDay, money } from "./format";
import { ownerName } from "./owner";
import {
  BUDGET_LABELS,
  type BudgetRange,
  DECIDER_LABELS,
  type Decider,
  WORK_LABELS,
  type WorkKind,
} from "./proposal-checks";

export const LETTER_MAX = 24_000;

export interface LetterFields {
  client: string;
  title: string;
  amount: number;
  currency: string;
  what: WorkKind | null;
  notes: string;
  budget: BudgetRange | null;
  decides: Decider | null;
  live_by: string | null;
}

const MARKS: [RegExp, string][] = [
  [/^\s{0,3}#{1,6}\s*/gm, ""],
  [/^\s*[-*+]\s+/gm, ""],
  [/^\s*>\s?/gm, ""],
  [/\*\*([^*]+)\*\*/g, "$1"],
  [/__([^_]+)__/g, "$1"],
  [/`([^`]+)`/g, "$1"],
  [/\[([^\]]+)\]\([^)]*\)/g, "$1"],
];

const plain = (text: string): string => MARKS.reduce((out, [mark, replace]) => out.replace(mark, replace), text).trim();

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

const BUILT: Record<WorkKind, string> = {
  website: `${WORK_LABELS.website}.`,
  "web-app": `${WORK_LABELS["web-app"]}.`,
  "agent-crew": `${WORK_LABELS["agent-crew"]}.`,
  other: `${WORK_LABELS.other}: the work you describe below.`,
};

const budgetLine = (budget: BudgetRange): string =>
  budget === "not-sure"
    ? "You are not sure of the budget yet, so the price below is the number to weigh."
    : `You named a budget of ${lower(BUDGET_LABELS[budget])}.`;

const PAYS: Record<Decider, string> = {
  me: "You decide and pay.",
  "my-company": "Your company decides and pays.",
  "someone-else": `${DECIDER_LABELS["someone-else"]} decides and pays: tell me who signs, and I send this to them too.`,
};

const NOT_INCLUDED =
  "Hosting, subscriptions and content written by someone else. Anything the scope above does not name goes in only when you agree to it in writing.";

const MY_PART = "I build it, I test it, and I hand it over with the steps to run it.";

const ROUNDS = "Two rounds of changes on the finished work. A round is one list, sent in one message.";

const list = (items: string[]): string =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

const part = (head: string, body: string) => `${head}\n${body}`;

const written = (day: string) =>
  calendarDay(new Date(`${day}T00:00:00`), { month: "long", day: "numeric", year: "numeric" });

export const senderName = (): string => ownerName(process.env.NEXT_PUBLIC_COLLECTOR_OWNER, "");

export const letterFor = (p: LetterFields & { letter: string | null }, signer: string): string =>
  p.letter?.trim() ? p.letter : letterOf(p, signer);

export function letterOf(p: LetterFields, signer: string): string {
  const name = signer.trim();
  const notes = p.notes ? plain(p.notes) : "";
  const live = p.live_by ?? "";
  const missing = [
    !p.what && "the scope",
    !notes && "what you asked for",
    !p.budget && "the budget",
    !p.decides && "who decides",
    !live && "the deadline",
    !name && "your name",
  ].filter((item): item is string => Boolean(item));
  const ask = [
    p.budget ? budgetLine(p.budget) : "",
    `The price for the scope above is ${money(p.amount, p.currency)}.`,
    "Reply yes to this email and I start the next working day.",
  ];
  const blocks = [
    `Subject: Proposal for ${p.client}: ${p.title}`,
    `Hi ${p.client},`,
    missing.length ? `TBD: ${list(missing)}.` : "",
    part("What will be built", p.what ? BUILT[p.what] : "TBD."),
    part("What you asked for", notes || "TBD."),
    part("What is not included", NOT_INCLUDED),
    part("Who does what", p.decides ? `${PAYS[p.decides]} ${MY_PART}` : MY_PART),
    part(
      "Timeline",
      live
        ? `Live by ${written(live)}. I show you each piece as it is done, so nothing lands as a surprise at the end.`
        : "TBD.",
    ),
    part("Review rounds", ROUNDS),
    part("To start", ask.filter(Boolean).join(" ")),
    name || "TBD.",
  ];
  return blocks.filter(Boolean).join("\n\n");
}
