import { typeLabel } from "../card-store";
import { teardownScore, teardownScoreAfter } from "../full-roast";
import { periodBuckets } from "../history";
import { issueNumber } from "../ticket";
import { readStatusRepos } from "./board";
import { type Config, config, type Service } from "./config";
import { type DeployRow, readDeployRows } from "./deploys";
import {
  type FullRoastEntry,
  type FullRoasts,
  type RoastTry,
  readFullRoasts,
  readRoastTries,
  roastKey,
  roastSites,
  runFullRoast,
} from "./full-roast";
import { ghCli } from "./gh";
import { snapshot } from "./machines";
import { expandHome } from "./paths";
import { runText } from "./run";

export const REROAST_INTERVAL_MS = 15 * 60_000;
export const TRY_AGAIN_MS = 24 * 60 * 60_000;
export const ROAST_MAX_AGE_MS = 7 * 24 * 60 * 60_000;
export const ROAST_SCORE_FLOOR = 80;

const say = (line: string) => console.log(`[reroast] ${line}`);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const bare = (repo: string) => repo.split("/").pop() || repo;

const repoMatches = (wanted: string, repo: string) =>
  wanted.includes("/")
    ? norm(wanted) === norm(repo) || (!repo.includes("/") && norm(bare(wanted)) === norm(repo))
    : norm(wanted) === norm(bare(repo));

const serviceMatches = (service: Service, repo: string) =>
  service.repo ? repoMatches(service.repo, repo) : norm(service.name) === norm(bare(repo));

export function dueRoasts(
  services: Service[],
  deploys: DeployRow[],
  roasts: FullRoasts,
  tries: Record<string, RoastTry> = {},
  now = Date.now(),
): Service[] {
  return services.filter((service) => {
    const tried = tries[service.url];
    if (tried && now - tried.at < TRY_AGAIN_MS) return false;
    let latest = Number.NEGATIVE_INFINITY;
    for (const d of deploys) {
      if (!serviceMatches(service, d.repo)) continue;
      const at = Date.parse(d.at);
      if (Number.isFinite(at) && at > latest) latest = at;
    }
    const roast = roasts[service.url];
    if (!roast) return Number.isFinite(latest);
    if (Number.isFinite(latest) && latest > roast.at) return true;
    return now - roast.at >= ROAST_MAX_AGE_MS;
  });
}

const runDueRoastsOf = async (due: Service[], deploys: DeployRow[]): Promise<void> => {
  if (!due.length) return;
  const key = roastKey();
  if (!key) return;
  const cfg = config();
  for (const service of due) {
    try {
      await runFullRoast(cfg, service.url, key);
      const entry = readFullRoasts()[service.url];
      let filed: RoastCards | null = null;
      if (entry) {
        filed = await fileRoastCards(service, entry, deploys).catch((e) => {
          say(`${service.name}: filing failed: ${(e as Error).message}`);
          return null;
        });
      }
      say(`${service.name} ${service.url}: done${filed ? ` (filed ${filed.fix})` : ""}`);
    } catch (e) {
      say(`${service.name} ${service.url} failed: ${(e as Error).message}`);
    }
  }
};

export const runDueRoasts = (due: Service[], deploys: DeployRow[] = []): Promise<void> => runDueRoastsOf(due, deploys);

const STATUS = () => expandHome("~/.local/bin/status");

const sectionOf = (text: string, heading: RegExp): string => {
  const at = heading.exec(text);
  if (!at) return "";
  const rest = text.slice(at.index + at[0].length);
  const next = /^#{2,3}\s+/m.exec(rest);
  return (next ? rest.slice(0, next.index) : rest).trim();
};

export function roastFixItems(text: string, count = 3): string[] {
  const section = sectionOf(text, /^#{2,3}\s+Prioriti[sz]ed fix list\s*$/im);
  const items: string[] = [];
  for (const line of section.split("\n")) {
    const m = /^\s*\d+\.\s+(.*)$/.exec(line);
    if (!m) continue;
    items.push(`${items.length + 1}. ${m[1].trim()}`);
    if (items.length === count) break;
  }
  return items;
}

export const wordsToCut = (text: string): string => sectionOf(text, /^#{1,3}\s+Words to cut\s*$/im);

export const roastFixTitle = (name: string, score: number) =>
  `Get the ${name} landing page to 80 or higher on PageRoast (now ${score})`;

export const roastReroastTitle = (name: string, score: number) =>
  `Re-roast the ${name} landing page after its roast fixes (was ${score})`;

export function roastFixBody(service: Service, text: string, score: number, at: number): string {
  const after = teardownScoreAfter(text);
  const lead =
    after == null
      ? ""
      : ` The report says its top 3 fixes alone reach ${after}, so do the whole list, not only the top 3.`;
  const day = new Date(at).toISOString().slice(0, 10);
  const fixes = roastFixItems(text);
  const words = wordsToCut(text);
  return [
    `${service.name}'s landing page (${service.url}) scores ${score}/100 on PageRoast's v2 scoring. James wants it at 80 or higher (${day}).${lead}`,
    "",
    "## What",
    "",
    "Work through the fix list and the word cuts below. The full report, with the exact new wording, is in the first comment.",
    "",
    "### Fix list",
    "",
    ...(fixes.length ? fixes : ["The report listed no fixes."]),
    "",
    "### Words to cut",
    "",
    words || "No words to cut in this report.",
    "",
    "## Limits",
    "",
    "- Never invent a quote, a number, a user or a result. Use proof that already exists. If a fix needs proof we do not have, skip it and list what is missing on this card for James.",
    "- Where the report is wrong about a fact or the product, keep the fact and say so in the PR.",
    "- Every line earns its spot and is the shortest clear version.",
    "- Keep `llms.txt`, the markdown copy, metadata and JSON-LD in step where they repeat a changed line.",
    `- The report was taken on ${day}. Check each fix against the live page first and skip what is already done.`,
    '- Say "routines", never "cron jobs".',
    "",
    "## Done when",
    "",
    "- The PR lists every fix as done or skipped, with the reason.",
    "- The PR has the page's word count before and after, counted the same way, and the after is lower.",
    "- Desktop and phone (425 x 857) screenshots show no overlaps, gaps or broken sections.",
    "- The repo's full check passes.",
    "- After the deploy, a fresh full PageRoast of the live page scores 80 or higher, and the score is on this card. Collector runs one by itself after a deploy. Below 80, this card stays open: put the new report on it and do another round.",
    "",
  ].join("\n");
}

export function roastReroastBody(service: Service, score: number, at: number, repo: string, fixNumber: number): string {
  const day = new Date(at).toISOString().slice(0, 10);
  const short = bare(repo);
  return [
    `Blocked by ${short}#${fixNumber}, which makes the roast fixes on ${service.url}. When that card is merged and live, roast the page again and record the new score. It was ${score}/100 on ${day}. James wants 80 or higher.`,
    "",
    "No repo change: expected",
    "",
    "## What",
    "",
    `1. Confirm the live site serves the merged commit of ${short}#${fixNumber}. If it does not yet, wait for the deploy.`,
    "2. On ezio (`ssh div@ezio` from altair), read `PAGEROAST_ADMIN` from `/home/div/code/pageroast/.env.production.local`. Never write the key on a card.",
    `3. Run one full teardown: \`POST https://pageroast.dividendsolo.com/api/teardown\` with the \`x-admin\` header and \`{"url":"${service.url}"}\`. Poll \`GET /api/teardown?id=<id>\` with the same header until \`status\` is \`done\`.`,
    "4. Run two free roasts of the page too: `POST /api/roast`, same header and body. One roast can move several points by chance, so report all three scores and the middle one.",
    `5. If the middle score is under 80, file the next round in this repo, P1: one card with the new report's top 3 fixes and its word cuts, and one re-roast card like this one, blocked by it. If the middle score did not go up from ${score}, file no new round; say so here and leave it for James.`,
    "",
    "## Done when",
    "",
    "- A comment headed `## Proof` holds the old score, the three new scores, the middle one, the teardown id and the new top 3 fixes.",
    "- The page scores 80 or higher, or the next two cards exist and are linked here, or the comment says the score did not go up.",
    "",
  ].join("\n");
}

export const isRoastCardTitle = (title: string) =>
  /\bon PageRoast \(now \d+\)\s*$/i.test(title.trim()) ||
  /^Re-roast the .+ landing page after its roast fixes \(was \d+\)\s*$/i.test(title.trim());

const cardRepoOf = (service: Service, deploys: DeployRow[]): string | null => {
  if (service.repo) return service.repo;
  let latest = Number.NEGATIVE_INFINITY;
  let repo: string | null = null;
  for (const d of deploys) {
    if (!d.repo.includes("/") || !serviceMatches(service, d.repo)) continue;
    const at = Date.parse(d.at);
    if (!Number.isFinite(at) || at <= latest) continue;
    latest = at;
    repo = d.repo;
  }
  return repo;
};

async function hasOpenRoastCard(repo: string): Promise<boolean | null> {
  const r = await runText([STATUS(), "list", "--repo", repo, "--json"], { timeout: 30 });
  if (!r.ok) return null;
  try {
    const data = JSON.parse(r.stdout);
    const cards = Array.isArray(data) ? data : Array.isArray(data?.cards) ? data.cards : null;
    if (!cards) return null;
    return cards.some((c: { title?: unknown }) => typeof c?.title === "string" && isRoastCardTitle(c.title));
  } catch {
    return null;
  }
}

async function createIssue(repo: string, title: string, body: string, type: string): Promise<number | null> {
  const made = await ghCli(
    ["issue", "create", "-R", repo, "--title", title, "--label", typeLabel(type), "--body-file", "-"],
    { timeout: 30, input: body },
  );
  if (!made.ok) {
    say(`card filing failed for ${repo}: ${made.error}`);
    return null;
  }
  const url = made.data.trim().split("\n").pop() || "";
  const number = issueNumber(url);
  if (!number) say(`card filing failed for ${repo}: gh gave no issue URL`);
  return number;
}

async function commentIssue(repo: string, number: number, body: string): Promise<void> {
  const done = await ghCli(["issue", "comment", "-R", repo, String(number), "--body-file", "-"], {
    timeout: 30,
    input: body,
  });
  if (!done.ok) say(`report comment failed on ${bare(repo)}#${number}: ${done.error}`);
}

const statusCmd = (args: string[]) => runText([STATUS(), ...args], { timeout: 30 });

export interface RoastCards {
  fix: string;
  reroast: string | null;
}

export async function fileRoastCards(
  service: Service,
  entry: FullRoastEntry,
  deploys: DeployRow[] = [],
): Promise<RoastCards | null> {
  const score = teardownScore(entry.text);
  if (score === null || score >= ROAST_SCORE_FLOOR) return null;
  const repo = cardRepoOf(service, deploys);
  if (!repo) return null;
  const roster = await readStatusRepos();
  if (!roster?.includes(repo)) return null;
  const open = await hasOpenRoastCard(repo);
  if (open !== false) return null;
  const fixNumber = await createIssue(
    repo,
    roastFixTitle(service.name, score),
    roastFixBody(service, entry.text, score, entry.at),
    "enhancement",
  );
  if (!fixNumber) return null;
  const fix = `${repo}#${fixNumber}`;
  const fixMoved = await statusCmd(["set", fix, "ready-for-agent"]);
  if (!fixMoved.ok) say(`status set failed on ${fix}: ${fixMoved.error}`);
  const fixRanked = await statusCmd(["priority", fix, "P1"]);
  if (!fixRanked.ok) say(`status priority failed on ${fix}: ${fixRanked.error}`);
  await commentIssue(repo, fixNumber, `PageRoast's full report on ${service.url} (${score}/100):\n\n${entry.text}`);
  const reNumber = await createIssue(
    repo,
    roastReroastTitle(service.name, score),
    roastReroastBody(service, score, entry.at, repo, fixNumber),
    "chore",
  );
  if (!reNumber) return { fix, reroast: null };
  const reroast = `${repo}#${reNumber}`;
  const reRanked = await statusCmd(["priority", reroast, "P1"]);
  if (!reRanked.ok) say(`status priority failed on ${reroast}: ${reRanked.error}`);
  const reMoved = await statusCmd(["set", reroast, "ready-for-agent"]);
  if (!reMoved.ok) say(`status set failed on ${reroast}: ${reMoved.error}`);
  const blocked = await statusCmd(["block", reroast, "--by", fix]);
  if (!blocked.ok) say(`status block failed on ${reroast}: ${blocked.error}`);
  say(`${service.name}: filed ${fix} and ${reroast}`);
  return { fix, reroast };
}

const candidateRepos = (cfg: Config, services: Service[]): string[] => {
  const projects = Array.isArray(cfg.projects) ? cfg.projects : Object.keys(cfg.projects || {});
  return [
    ...new Set([
      ...projects.filter((r): r is string => typeof r === "string" && Boolean(r)),
      ...(cfg.github_repos || []).map((r) => r.repo),
      ...services.map((s) => s.repo).filter((r): r is string => Boolean(r)),
    ]),
  ];
};

let running = false;

export async function reroastPass(): Promise<void> {
  if (running || !roastKey()) return;
  running = true;
  try {
    const cfg = config();
    const services = roastSites(cfg);
    if (!services.length) return;
    const repos = candidateRepos(cfg, services);
    const machine = ((await snapshot.get()).machines || []).flatMap((m: any) => m.pull_deploys || []);
    const start = periodBuckets("months", new Date())[0].from;
    const deploys = await readDeployRows(repos, machine, start);
    const due = dueRoasts(services, deploys, readFullRoasts(), readRoastTries());
    await runDueRoasts(due, deploys);
  } finally {
    running = false;
  }
}

export function startReroast(): void {
  const loop = () => {
    setTimeout(async () => {
      try {
        await reroastPass();
      } catch (e) {
        say(`pass failed: ${(e as Error).message}`);
      }
      loop();
    }, REROAST_INTERVAL_MS);
  };
  void reroastPass()
    .catch((e) => say(`pass failed: ${(e as Error).message}`))
    .then(loop);
}
