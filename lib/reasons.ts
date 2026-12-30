import { providerLimit } from "./provider-limit";

export const NO_REASON = "it didn't say why";
export const IN_THE_HOVER = "hover for the error";

export const HERMES_RESTARTING = /\bruntime_draining\b|\bGateway (?:draining|starting)\b/i;

const READABLE_CHARS = 110;

const REASONS: [RegExp, string][] = [
  [/Tailscale is stopped/i, "Tailscale is stopped"],
  [
    /usage for .{1,20} is used up|usage limits? (?:is )?reached|reached your .{0,30}usage limit/i,
    "its AI usage ran out",
  ],
  [/\bX API credits ran out\b/i, "the X API credits ran out"],
  [/out of credits|insufficient[_ ](?:credits|balance|quota)|credits (?:are )?exhausted/i, "its AI credits ran out"],
  [/rate[- ]limit|too many requests|\bHTTP 429\b/i, "it hit a rate limit"],
  [/\b(?:no|missing) \w*(?:API_KEY|TOKEN)\b|(?:API_KEY|TOKEN)\S* (?:is )?(?:missing|not set)/i, "its key is missing"],
  [
    /\bHTTP 401\b|unauthori[sz]ed|not logged in|login (?:has )?expired|signed out|failed to authenticate|invalid api key|authentication failed|permission denied \(/i,
    "its login was refused",
  ],
  [HERMES_RESTARTING, "Hermes was restarting"],
  [/gateway\b.{0,20}\b(?:down|not running|stopped)/i, "the Hermes gateway is down"],
  [/timed? ?out|timeout|ETIMEDOUT/i, "it timed out"],
  [
    /could not resolve|EAI_AGAIN|ENOTFOUND|no route to host|ECONNREFUSED|ECONNRESET|ENETUNREACH|EHOSTUNREACH|connection (?:refused|reset|closed)|fetch failed|is not answering/i,
    "there was no connection",
  ],
  [/ENOSPC|no space left|disk (?:is )?full/i, "the disk is full"],
  [/out of memory|ENOMEM|MemoryError/i, "it ran out of memory"],
  [
    /^\W*interrupted\W*$|\bSIG(?:TERM|KILL|INT)\b|\bexit(?:ed with code)? (?:130|137|143)\b/i,
    "it was interrupted partway",
  ],
  [/\b[1-9]\d* (?:failed, \d+ passed|tests? failed)\b|\btests? fail/i, "its tests failed"],
  [/command not found|no such file|ENOENT|ModuleNotFoundError/i, "something it needs is missing"],
];

const COMMAND =
  /(?:\S*\/)?\b(?:python3?|bash|sh|node|bun|bunx|uvx?|npx|npm|pnpm|git|gh|ssh|curl)\s+(?=(?:run\s+)?(?:-|\S*\/|\S+\.(?:py|sh|ts|js|mjs)\b))[^:;`]*?(?=\s+(?:failed|exited|timed|returned)\b|[:;`]|$)/g;

export function cleanError(raw: string | null | undefined): string {
  return String(raw ?? "")
    .replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g"), "")
    .replace(/`[^`]*\s[^`]*`/g, "a command")
    .replace(/\b\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?/g, "")
    .replace(/https?:\/\/([^\s/:)]+)[^\s),;]*/g, "$1")
    .replace(COMMAND, "a command")
    .replace(/(^|[\s("'=])(?:~|\.{0,2})?\/(?:[^\s/:,;)"']+\/)*([^\s/:,;)"']+)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

function readable(raw: string): boolean {
  const text = raw.trim();
  return (
    text.length > 0 &&
    text.length <= READABLE_CHARS &&
    cleanError(text) === text &&
    /[a-z]{3,} [a-z]{2,}/i.test(text) &&
    !/[{}<>|$\\=;]|--\w|\bexit(?:ed)?\b.*\d|\w+(?:Error|Exception)\b/.test(text)
  );
}

const lower = (text: string) => (/^[A-Z][a-z]+ /.test(text) ? text[0].toLowerCase() + text.slice(1) : text);

export function plainReason(raw: string | null | undefined): string | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const limit = providerLimit(text);
  if (limit) return limit;
  const known = REASONS.find(([pattern]) => pattern.test(text));
  if (known) return known[1];
  const status = text.match(/\b(?:HTTP|status) ?(\d{3})\b/i)?.[1];
  if (status) return `the server answered with error ${status}`;
  return readable(text) ? lower(text).replace(/\.$/, "") : null;
}

const ONLY_A_CODE = /^(?:last run |script )?exit(?:ed)?(?: with code)? \d+$/i;

export function reasonOr(raw: string | null | undefined): string {
  const text = String(raw ?? "").trim();
  return plainReason(text) ?? (text && !ONLY_A_CODE.test(text) ? IN_THE_HOVER : NO_REASON);
}

const INITIALS = new Set(["ai", "ci", "gsc", "seo", "ui", "x"]);

export function spokenName(name: string | null | undefined): string {
  const text = String(name || "").trim();
  if (!text) return "A routine";
  if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(text)) return text;
  const words = text.split(/[-_]/).map((w) => (INITIALS.has(w) ? w.toUpperCase() : w));
  const line = words.join(" ");
  return line[0].toUpperCase() + line.slice(1);
}

export function plainTitle(title: string | null | undefined): string {
  return String(title ?? "")
    .replace(/\bfails `[^`]*\s[^`]*`/g, "fails its checks")
    .replace(/\s*\([0-9a-f]{7,40}\)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}
