import { repoName } from "./queue";

export interface RunFile {
  file: string;
  started: number;
  ended: number;
  text: string;
}

export interface RunLine {
  at: number | null;
  text: string;
}

export interface RunRow {
  file: string;
  machine: string;
  at: number;
  ended: number;
  repo: string | null;
  card: number | null;
  title: string | null;
  what: string | null;
  result: string;
  failed: boolean;
  seconds: number | null;
  pr: string | null;
}

export const RUNS_SHOWN = 20;
const REPORT_CHARS = 220;
const RESULT_CHARS = 90;
const START_SLACK_S = 300;

const ESC = String.fromCharCode(27);
const ANSI = new RegExp(`${ESC}\\[[0-9;?]*[a-zA-Z]`, "g");
const OSC = new RegExp(`${ESC}\\][^\\u0007${ESC}]*(?:\\u0007|${ESC}\\\\)`, "g");
export const stripAnsi = (text: string): string => text.replace(ANSI, "").replace(OSC, "").replace(/\r/g, "");

const FILE = /^(build|review|split)-(.+?)-(\d+)-(\d{8}-\d{6}|\d{6})\.log$/;

export function runFile(name: string): { role: string; repo: string; card: number } | null {
  const m = FILE.exec(name);
  return m ? { role: m[1], repo: m[2], card: Number(m[3]) } : null;
}

const HEADER_LINE = /^# .*$/gm;
const TRUNCATED = /^…/;
const PROSE = /^[\w"'“#*>-]/;
const ENDS = /[.!?…]$/;
const WORDS = 10;
const RESULT_LINE = /^RESULT:\s*(.+)$/m;
const SENTENCE = /(?<=[.!?])\s+(?=["'“([]?[A-Z0-9])/;

export function cut(text: string, max = RESULT_CHARS): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const at = flat.lastIndexOf(" ", max);
  return `${flat.slice(0, at > 20 ? at : max).trim()}…`;
}

const LIST = /^[-*] /;

function isReport(para: string): boolean {
  if (!para || !PROSE.test(para) || LIST.test(para) || TRUNCATED.test(para)) return false;
  if (para.startsWith("session_id:")) return false;
  return ENDS.test(para) || para.split(" ").length >= WORDS;
}

export function reportOf(text: string): string | null {
  const body = stripAnsi(text).split(/^RESULT:/m)[0];
  const paras = body.split(/\n\s*\n/).map((p) => p.replace(HEADER_LINE, "").replace(/\s+/g, " ").trim());
  const last = paras.findLast(isReport);
  return last ? cut(last.split(SENTENCE).slice(0, 2).join(" "), REPORT_CHARS) : null;
}

export function resultOf(text: string): string | null {
  const m = stripAnsi(text).match(RESULT_LINE);
  return m ? cut(m[1], REPORT_CHARS) : null;
}

export const REF = /^(build|review|regate|merge|split) ([\w.-]+)#(\d+)\b/;

const LINE_ROLE: Record<string, string> = { regate: "build" };
export const ANY_ROLE = "merge";

export function runLineOf(text: string, at: number | null): { key: string; role: string; line: RunLine } | null {
  const m = REF.exec(text);
  return m ? { key: `${m[2]}#${m[3]}`, role: LINE_ROLE[m[1]] ?? m[1], line: { at, text } } : null;
}

export interface RunOutcome {
  pr: string | null;
  merged: boolean;
  gateFailed: boolean;
  gatePassed: boolean;
  overBudget: boolean;
  verdict: string | null;
  done: string | null;
  note: string | null;
}

const EMPTY: RunOutcome = {
  pr: null,
  merged: false,
  gateFailed: false,
  gatePassed: false,
  overBudget: false,
  verdict: null,
  done: null,
  note: null,
};

const PR_URL = / PR (https?:\/\/\S+)/;
const GATE_FAILED = /gate FAILED/i;
const GATE_PASSED = /gate passed/i;
const MERGED = /merged, card closed/;
const OVER_BUDGET = /over 2 hours/;
const CARD_NOW = /card now ([\w-]+)/;
const NOTE = /^[a-z]+ [\w.-]+#\d+: (.+)$/;
const START_LINE = /\blog \S+$/;

export function outcomeOf(text: string, into: RunOutcome = { ...EMPTY }): RunOutcome {
  const done = text.includes(" done: ");
  const url = PR_URL.exec(text)?.[1];
  if (url) into.pr = url;
  if (MERGED.test(text)) into.merged = true;
  if (done && GATE_FAILED.test(text)) into.gateFailed = true;
  if (done && GATE_PASSED.test(text)) into.gatePassed = true;
  if (OVER_BUDGET.test(text)) into.overBudget = true;
  if (done) {
    into.verdict = CARD_NOW.exec(text)?.[1] ?? into.verdict;
    into.done = text.slice(text.indexOf(" done: ") + 7).trim();
  }
  if (!done && !url && !START_LINE.test(text)) into.note = NOTE.exec(text)?.[1]?.trim() ?? into.note;
  return into;
}

export function resultText(o: RunOutcome, result: string | null): string {
  if (o.overBudget) return "Stopped after 2 h; card split";
  if (o.merged) return o.gateFailed ? "Gate failed, then merged" : "Merged";
  if (o.gateFailed && o.gatePassed) return "Gate failed, then passed";
  if (o.gateFailed) return "Gate failed";
  if (o.verdict === "changes-requested") return "Kicked back";
  if (o.verdict === "ready-to-merge") return "Approved";
  if (o.gatePassed) return "PR opened";
  if (o.done) return cut(o.done);
  if (o.note) return cut(o.note);
  if (result) return cut(result);
  return "No result";
}

export function runRows(files: RunFile[], lines: RunLine[], machine = ""): RunRow[] {
  const rows = files.map((f) => ({
    file: f.file,
    machine,
    at: f.started,
    ended: f.ended,
    repo: runFile(f.file)?.repo ?? null,
    card: runFile(f.file)?.card ?? null,
    title: null,
    what: reportOf(f.text),
    result: "",
    seconds: Math.max(0, Math.round(f.ended - f.started)),
    pr: null,
  }));

  const roles = files.map((f) => runFile(f.file)?.role ?? null);
  const byCard = new Map<string, number[]>();
  for (let i = 0; i < rows.length; i++) {
    const key = `${rows[i].repo}#${rows[i].card}`;
    byCard.set(key, [...(byCard.get(key) ?? []), i]);
  }

  const parsed = lines.flatMap((l) => runLineOf(l.text, l.at) ?? []);
  const outcomes = rows.map(() => ({ ...EMPTY }));
  for (const [key, indexes] of byCard) {
    const ordered = [...indexes].sort((a, b) => rows[a].at - rows[b].at);
    for (const { role, line } of parsed
      .filter((p) => p.key === key)
      .sort((a, b) => (a.line.at ?? 0) - (b.line.at ?? 0))) {
      const own = role === ANY_ROLE ? ordered : ordered.filter((i) => roles[i] === role);
      if (!own.length) continue;
      const at = line.at ?? Number.POSITIVE_INFINITY;
      const before = own.filter((i) => rows[i].at <= at);
      const early = rows[own[0]].at - at <= START_SLACK_S;
      const hit = before.at(-1) ?? (early ? own[0] : undefined);
      if (hit === undefined) continue;
      outcomeOf(line.text, outcomes[hit]);
    }
  }

  return rows.map((r, i) => ({
    ...r,
    result: resultText(outcomes[i], resultOf(files[i].text)),
    failed: outcomeFailed(outcomes[i]),
    pr: outcomes[i].pr,
  }));
}

export const outcomeFailed = (o: RunOutcome): boolean => o.gateFailed && !o.gatePassed && !o.merged;

export interface CardRun {
  at: number;
  role: string;
  failed: boolean;
}

export function newestRunByCard(rows: RunRow[]): Map<string, CardRun> {
  const out = new Map<string, CardRun>();
  for (const r of rows) {
    if (!r.repo || r.card == null) continue;
    const key = `${repoName(r.repo)}#${r.card}`;
    const seen = out.get(key);
    if (seen && seen.at >= r.at) continue;
    out.set(key, { at: r.at, role: runFile(r.file)?.role ?? "", failed: r.failed });
  }
  return out;
}

export function recent(rows: RunRow[], limit = RUNS_SHOWN): RunRow[] {
  return [...rows].sort((a, b) => b.at - a.at).slice(0, limit);
}

export function mergeRuns(machines: { name: string; rows: RunRow[] }[], limit = RUNS_SHOWN): RunRow[] {
  return recent(
    machines.flatMap((m) => m.rows.map((r) => ({ ...r, machine: m.name }))),
    limit,
  );
}

export function runWhat(report: string | null, prTitle: string | null, cardTitle: string | null): string | null {
  return report || prTitle || cardTitle || null;
}
