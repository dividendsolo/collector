import fs from "node:fs";
import type { BriefConfig } from "../briefs";
import { CARD_START_ACTIONS, type CardStart, cardStartOf, PROFILE_NAME } from "../card-start";
import { HOSTING_KINDS } from "../hosting";
import { WORK_KINDS, workKindOf } from "../proposal-checks";
import type { StatusSets } from "../statuses";
import { CONFIG_PATH } from "./paths";
import { tailnetAddress } from "./tailnet";
import { writeJson } from "./write-json";

export interface Machine {
  name: string;
  ssh?: string;
}
export const machinesOf = (cfg: { machines?: Machine[] }): Machine[] =>
  cfg.machines?.length ? cfg.machines : [{ name: "this machine" }];

export interface Service {
  name: string;
  url: string;
  repo?: string;
  headers?: Record<string, string>;
  paid?: boolean;
}
export interface Vendor {
  name: string;
  url: string;
  feed?: string;
  probe?: string;
  attention?: boolean;
  criticality?: string;
}
export interface Subscription {
  name: string;
  amount: number;
  billing?: string;
  currency?: string;
  status?: string;
  project?: string;
  renews?: string;
}
export interface ProjectStage {
  name: string;
  customers?: number;
  as_of?: string;
  cold?: string;
}
export interface ProjectEntry {
  stage?: ProjectStage;
  hosting?: string;
  emoji?: string;
}
export interface BillingAccount {
  provider: string;
  key: string;
  note?: string;
}
export interface Board {
  lanes: Record<string, string | null>;
  priorities: Record<string, string>;
  label_repos?: string[];
  products?: string[];
  interval?: number;
}
export interface AnalyticsSource {
  name?: string;
  url: string;
  key: string;
  sites: string[];
  tz?: string;
  repos?: Record<string, string>;
}
export interface GithubRepo {
  repo: string;
  name?: string;
}
export interface StoreSource {
  url: string;
  key: string;
}

export const CARDS_KINDS = ["local", "github", "server"] as const;
export type CardsKind = (typeof CARDS_KINDS)[number];

export interface ProposalChecks {
  minimum_budget?: number;
  takes?: string[];
}

export interface RepoRename {
  from: string;
  to: string;
}

export interface FixSkills {
  triage?: string;
  waiting?: string;
  diagnosing?: string;
}

export interface YoutubeSource {
  machine?: string;
  channel?: string;
}
export interface Watch {
  name: string;
  machine?: string;
  process?: string;
  session?: string;
  launchd?: string;
  log?: string;
  heartbeat?: string;
  idle_after?: number;
  fail_on?: string;
}
export interface Config {
  machines?: Machine[];
  jobs?: Record<string, string>;
  launchd_prefixes?: string[];
  ok_exits?: Record<string, Record<string, string>>;
  work_script?: {
    label?: string;
    name?: string;
    jobs?: string[];
    steps?: string;
  };
  card_start?: CardStart;
  watch?: Watch[];
  verify_label?: string;
  services?: Service[];
  vendors?: Vendor[];
  domains?: string[];
  statuses?: Partial<StatusSets>;
  tickets?: { each?: string[]; count?: string[]; all?: string[]; command?: string[] };
  board?: Board;
  subscriptions?: Subscription[];
  projects?: string[] | Record<string, ProjectEntry>;
  actions_minutes?: number;
  agent_notes?: Record<string, string>;
  billing?: Record<string, BillingAccount | BillingAccount[]>;
  repos_dir?: string;
  foreman_dir?: string;
  crew_model?: string;
  analytics?: AnalyticsSource[];
  github_repos?: GithubRepo[];
  store?: StoreSource;
  serve_devices?: string[];
  youtube?: YoutubeSource;
  proposal_checks?: ProposalChecks;
  tier_prices?: Record<string, number>;
  briefs?: BriefConfig[];
  repo_rename?: RepoRename;
  x_skill?: string;
  agent_stack_dir?: string;
  aiProviders?: string[];
  ai_links?: Record<string, string>;
  waiting_profile?: string;
  cla_allowlist?: string[];
  fix_skills?: FixSkills;
  container?: "yes" | "no";
  start_at_login?: "yes" | "no";
  github?: "yes" | "no";
  cards?: CardsKind;
  hermes?: "yes" | "no";
  crew?: "yes" | "no";
  scheduled?: "yes" | "no";
  [key: string]: unknown;
}

export const CONFIG_KEYS = [
  "machines",
  "jobs",
  "launchd_prefixes",
  "ok_exits",
  "work_script",
  "card_start",
  "watch",
  "verify_label",
  "services",
  "vendors",
  "domains",
  "statuses",
  "tickets",
  "board",
  "subscriptions",
  "projects",
  "agent_notes",
  "billing",
  "actions_minutes",
  "repos_dir",
  "foreman_dir",
  "crew_model",
  "analytics",
  "github_repos",
  "store",
  "serve_devices",
  "youtube",
  "proposal_checks",
  "tier_prices",
  "briefs",
  "repo_rename",
  "x_skill",
  "agent_stack_dir",
  "aiProviders",
  "ai_links",
  "waiting_profile",
  "cla_allowlist",
  "fix_skills",
  "container",
  "start_at_login",
  "github",
  "cards",
  "hermes",
  "crew",
  "scheduled",
] as const;

const KNOWN_KEYS = new Set<string>(CONFIG_KEYS);

export const PROJECT_STAGES = ["idea", "manual", "build", "first-100", "grow", "sustain", "shelf", "none"] as const;
export const API_CRITICALITIES = ["low", "medium", "high", "critical"] as const;

export const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !DAY.test(v)) return false;
  const d = new Date(`${v}T12:00:00`);
  const pad = (n: number) => String(n).padStart(2, "0");
  return !Number.isNaN(d.getTime()) && `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` === v;
}

const object = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const who = (n: unknown) => (typeof n === "string" ? n : "?");
const allowed = (values: readonly string[], v: unknown): v is string => typeof v === "string" && values.includes(v);

export function projectRepos(cfg: Config = {}): string[] {
  const p = cfg.projects;
  if (Array.isArray(p)) return p.filter((r): r is string => typeof r === "string");
  return p && typeof p === "object" ? Object.keys(p) : [];
}

export function stageValue(v: unknown): ProjectStage | undefined {
  const stage = object(v);
  if (!stage || !allowed(PROJECT_STAGES, stage.name)) return undefined;
  return {
    name: stage.name,
    ...(typeof stage.customers === "number" ? { customers: stage.customers } : {}),
    ...(typeof stage.as_of === "string" ? { as_of: stage.as_of } : {}),
    ...(typeof stage.cold === "string" ? { cold: stage.cold } : {}),
  };
}

export function projectStage(cfg: Config, repo: string): ProjectStage | undefined {
  return stageValue(object(object(cfg.projects)?.[repo])?.stage);
}

export function projectHosting(cfg: Config, repo: string): string | undefined {
  const hosting = object(object(cfg.projects)?.[repo])?.hosting;
  return typeof hosting === "string" ? hosting : undefined;
}

export function projectEmoji(cfg: Config, repo: string): string | undefined {
  for (const key of projectRepos(cfg)) {
    if (key !== repo && key.split("/").pop() !== repo) continue;
    const emoji = object(object(cfg.projects)?.[key])?.emoji;
    if (typeof emoji === "string" && emoji.trim()) return emoji;
  }
  return undefined;
}

export function repoNames(cfg: Config, repo: string): string[] {
  const chosen = projectRepos(cfg);
  const exact = chosen.filter((p) => p.split("/").pop() === repo);
  return exact.length ? exact : [...new Set(chosen.map((p) => p.split("/")[0]))].map((o) => `${o}/${repo}`);
}

export function stageProblemsAt(at: string, v: unknown): string[] {
  if (v == null) return [];
  const s = object(v);
  if (!s) return [`${at} ${JSON.stringify(v)} is not an object with a name`];
  const out: string[] = [];
  if (!allowed(PROJECT_STAGES, s.name))
    out.push(`${at}.name ${JSON.stringify(s.name ?? null)} is not one of ${PROJECT_STAGES.join(", ")}`);
  if (s.customers != null && (!Number.isInteger(s.customers) || (s.customers as number) < 0))
    out.push(`${at}.customers ${JSON.stringify(s.customers)} is not a whole number of paying customers, 0 or more`);
  for (const day of ["as_of", "cold"] as const)
    if (s[day] != null && !isDay(s[day])) out.push(`${at}.${day} ${JSON.stringify(s[day])} is not a date (YYYY-MM-DD)`);
  return out;
}

export function badConfigValues(cfg: unknown): string[] {
  const c = object(cfg) ?? {};
  const out: string[] = [];
  for (const [repo, v] of Object.entries(object(c.projects) ?? {})) {
    out.push(...stageProblemsAt(`projects["${repo}"].stage`, object(v)?.stage));
    const { hosting, emoji } = object(v) ?? {};
    if (hosting != null && !allowed(HOSTING_KINDS, hosting))
      out.push(`projects["${repo}"].hosting ${JSON.stringify(hosting)} is not one of ${HOSTING_KINDS.join(", ")}`);
    if (emoji != null && (typeof emoji !== "string" || !emoji.trim()))
      out.push(`projects["${repo}"].emoji ${JSON.stringify(emoji)} is not one emoji`);
  }
  for (const [i, v] of list(c.vendors).entries()) {
    const { name, criticality } = object(v) ?? {};
    if (criticality != null && !allowed(API_CRITICALITIES, criticality))
      out.push(
        `vendors[${i}] (${who(name)}).criticality ${JSON.stringify(criticality)} is not one of ${API_CRITICALITIES.join(", ")}`,
      );
  }
  for (const [i, v] of list(c.subscriptions).entries()) {
    const { name, renews } = object(v) ?? {};
    if (renews != null && !isDay(renews))
      out.push(`subscriptions[${i}] (${who(name)}).renews ${JSON.stringify(renews)} is not a date (YYYY-MM-DD)`);
  }
  for (const [i, v] of list(c.services).entries()) {
    const { name, paid, repo } = object(v) ?? {};
    if (paid != null && typeof paid !== "boolean")
      out.push(`services[${i}] (${who(name)}).paid ${JSON.stringify(paid)} is not true or false`);
    if (repo != null && (typeof repo !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(repo)))
      out.push(`services[${i}] (${who(name)}).repo ${JSON.stringify(repo)} is not owner/name`);
  }
  if (c.container != null && c.container !== "yes" && c.container !== "no")
    out.push(`container ${JSON.stringify(c.container)} is not yes or no`);
  if (c.start_at_login != null && c.start_at_login !== "yes" && c.start_at_login !== "no")
    out.push(`start_at_login ${JSON.stringify(c.start_at_login)} is not yes or no`);
  if (c.github != null && c.github !== "yes" && c.github !== "no")
    out.push(`github ${JSON.stringify(c.github)} is not yes or no`);
  if (c.cards != null && !allowed(CARDS_KINDS, c.cards))
    out.push(`cards ${JSON.stringify(c.cards)} is not one of ${CARDS_KINDS.join(", ")}`);
  if (c.hermes != null && c.hermes !== "yes" && c.hermes !== "no")
    out.push(`hermes ${JSON.stringify(c.hermes)} is not yes or no`);
  if (c.crew != null && c.crew !== "yes" && c.crew !== "no")
    out.push(`crew ${JSON.stringify(c.crew)} is not yes or no`);
  if (c.scheduled != null && c.scheduled !== "yes" && c.scheduled !== "no")
    out.push(`scheduled ${JSON.stringify(c.scheduled)} is not yes or no`);
  if (c.card_start != null && !cardStartOf(c.card_start)) {
    const start = object(c.card_start);
    if (!start) out.push(`card_start ${JSON.stringify(c.card_start)} is not an object with action, profile and yolo`);
    else {
      const { action, profile, yolo } = start;
      if (action != null && !allowed(CARD_START_ACTIONS, action))
        out.push(`card_start.action ${JSON.stringify(action)} is not one of ${CARD_START_ACTIONS.join(", ")}`);
      if (profile != null && (typeof profile !== "string" || !PROFILE_NAME.test(profile)))
        out.push(`card_start.profile ${JSON.stringify(profile)} is not a Hermes profile name`);
      if (action === "hermes" && typeof profile !== "string")
        out.push(`card_start.profile is missing for the hermes action`);
      if (yolo != null && typeof yolo !== "boolean")
        out.push(`card_start.yolo ${JSON.stringify(yolo)} is not true or false`);
    }
  }
  if (c.proposal_checks != null) {
    const rules = object(c.proposal_checks);
    if (!rules)
      out.push(`proposal_checks ${JSON.stringify(c.proposal_checks)} is not an object with minimum_budget and takes`);
    else {
      const minimum = rules.minimum_budget;
      if (minimum != null && (typeof minimum !== "number" || !(minimum >= 0)))
        out.push(`proposal_checks.minimum_budget ${JSON.stringify(minimum)} is not an amount of dollars, 0 or more`);
      if (rules.takes != null && !Array.isArray(rules.takes))
        out.push(`proposal_checks.takes ${JSON.stringify(rules.takes)} is not a list of kinds of work`);
      else
        for (const [i, kind] of list(rules.takes).entries())
          if (typeof kind !== "string" || !workKindOf(kind))
            out.push(
              `proposal_checks.takes[${i}] ${JSON.stringify(kind)} is not one of the kinds of work a proposal can be: ${WORK_KINDS.join(", ")}`,
            );
    }
  }
  if (c.tier_prices != null) {
    const prices = object(c.tier_prices);
    if (!prices) out.push(`tier_prices ${JSON.stringify(c.tier_prices)} is not an object of tier name to dollars`);
    else
      for (const [tier, amount] of Object.entries(prices)) {
        if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0)
          out.push(
            `tier_prices[${JSON.stringify(tier)}] ${JSON.stringify(amount)} is not an amount of dollars, 0 or more`,
          );
      }
  }
  if (c.briefs != null) {
    if (!Array.isArray(c.briefs))
      out.push(`briefs ${JSON.stringify(c.briefs)} is not a list of Briefs with a name and an optional skill`);
    else
      for (const [i, v] of c.briefs.entries()) {
        const brief = object(v);
        if (!brief) {
          out.push(`briefs[${i}] ${JSON.stringify(v)} is not an object with a name and an optional skill`);
          continue;
        }
        if (typeof brief.name !== "string" || !brief.name.trim())
          out.push(`briefs[${i}].name ${JSON.stringify(brief.name ?? null)} is not a Brief name`);
        if (brief.skill != null && (typeof brief.skill !== "string" || !brief.skill.trim()))
          out.push(`briefs[${i}] (${who(brief.name)}).skill ${JSON.stringify(brief.skill)} is not a skill name`);
      }
  }
  if (c.repo_rename != null) {
    const rename = object(c.repo_rename);
    if (!rename) out.push(`repo_rename ${JSON.stringify(c.repo_rename)} is not an object with from and to`);
    else
      for (const field of ["from", "to"] as const) {
        const repo = rename[field];
        if (typeof repo !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(repo))
          out.push(`repo_rename.${field} ${JSON.stringify(repo ?? null)} is not owner/name`);
      }
  }
  if (c.x_skill != null && (typeof c.x_skill !== "string" || !c.x_skill.trim()))
    out.push(`x_skill ${JSON.stringify(c.x_skill)} is not a skill name`);
  if (c.agent_stack_dir != null && (typeof c.agent_stack_dir !== "string" || !c.agent_stack_dir.trim()))
    out.push(`agent_stack_dir ${JSON.stringify(c.agent_stack_dir)} is not a folder`);
  if (c.foreman_dir != null && (typeof c.foreman_dir !== "string" || !c.foreman_dir.trim()))
    out.push(`foreman_dir ${JSON.stringify(c.foreman_dir)} is not a folder`);
  if (c.aiProviders != null) {
    if (
      !Array.isArray(c.aiProviders) ||
      !c.aiProviders.every((p) => typeof p === "string" && /^[a-z0-9][a-z0-9._-]*$/.test(p))
    )
      out.push(`aiProviders ${JSON.stringify(c.aiProviders)} is not a list of provider names`);
  }
  if (c.ai_links != null) {
    const links = object(c.ai_links);
    if (!links) out.push(`ai_links ${JSON.stringify(c.ai_links)} is not an object of provider name to a link`);
    else
      for (const [slug, url] of Object.entries(links))
        if (typeof url !== "string" || !/^https?:\/\/\S+$/.test(url))
          out.push(`ai_links[${JSON.stringify(slug)}] ${JSON.stringify(url)} is not a web address`);
  }
  if (c.waiting_profile != null && (typeof c.waiting_profile !== "string" || !PROFILE_NAME.test(c.waiting_profile)))
    out.push(`waiting_profile ${JSON.stringify(c.waiting_profile)} is not a Hermes profile name`);
  if (c.cla_allowlist != null) {
    if (!Array.isArray(c.cla_allowlist))
      out.push(`cla_allowlist ${JSON.stringify(c.cla_allowlist)} is not a list of GitHub logins`);
    else
      for (const [i, login] of c.cla_allowlist.entries())
        if (typeof login !== "string" || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(login))
          out.push(`cla_allowlist[${i}] ${JSON.stringify(login)} is not a GitHub login`);
  }
  if (c.fix_skills != null) {
    const skills = object(c.fix_skills);
    if (!skills)
      out.push(
        `fix_skills ${JSON.stringify(c.fix_skills)} is not an object with triage, waiting and diagnosing skills`,
      );
    else
      for (const field of ["triage", "waiting", "diagnosing"] as const) {
        const value = skills[field];
        if (value != null && (typeof value !== "string" || !value.trim()))
          out.push(`fix_skills.${field} ${JSON.stringify(value)} is not a skill name`);
      }
  }
  for (const [i, v] of list(c.analytics).entries()) {
    const { name, url, key, sites, tz, repos } = object(v) ?? {};
    const at = `analytics[${i}] (${who(name ?? url)})`;
    if (typeof url !== "string" || !/^https?:\/\//.test(url)) out.push(`${at}.url is not an http or https address`);
    if (typeof key !== "string" || !key) out.push(`${at}.key is not the name of a key in .env`);
    if (!Array.isArray(sites) || !sites.every((s) => typeof s === "string"))
      out.push(`${at}.sites is not a list of site names`);
    if (tz != null && !validZone(tz)) out.push(`${at}.tz ${JSON.stringify(tz)} is not a time zone`);
    if (repos != null) {
      const map = object(repos);
      if (!map) out.push(`${at}.repos is not an object of site to owner/name`);
      else
        for (const [site, repo] of Object.entries(map))
          if (typeof repo !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(repo))
            out.push(`${at}.repos[${JSON.stringify(site)}] ${JSON.stringify(repo)} is not owner/name`);
    }
  }
  for (const [i, v] of list(c.github_repos).entries()) {
    const { repo } = object(v) ?? {};
    if (typeof repo !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(repo))
      out.push(`github_repos[${i}].repo ${JSON.stringify(repo)} is not owner/name`);
  }
  if (c.board != null) {
    const products = object(c.board)?.products;
    if (products != null && (!Array.isArray(products) || !products.every((p) => typeof p === "string")))
      out.push(`board.products ${JSON.stringify(products)} is not a list of repo names`);
  }
  if (c.store != null) {
    const store = object(c.store);
    if (!store) out.push(`store ${JSON.stringify(c.store)} is not an object with url and key`);
    else {
      if (typeof store.url !== "string" || !/^https?:\/\//.test(store.url))
        out.push(`store.url ${JSON.stringify(store.url ?? null)} is not an http or https address`);
      if (typeof store.key !== "string" || !store.key)
        out.push(`store.key ${JSON.stringify(store.key ?? null)} is not the name of a key in .env`);
    }
  }
  if (c.serve_devices != null) {
    if (!Array.isArray(c.serve_devices))
      out.push(`serve_devices ${JSON.stringify(c.serve_devices)} is not a list of tailnet addresses`);
    else
      for (const [i, device] of c.serve_devices.entries())
        if (typeof device !== "string" || !tailnetAddress(device))
          out.push(`serve_devices[${i}] ${JSON.stringify(device)} is not a tailnet address`);
  }
  if (c.youtube != null) {
    const youtube = object(c.youtube);
    if (!youtube) out.push(`youtube ${JSON.stringify(c.youtube)} is not an object with machine and channel`);
    else {
      if (typeof youtube.machine !== "string" || !youtube.machine)
        out.push(`youtube.machine ${JSON.stringify(youtube.machine ?? null)} is not the name of a machine in machines`);
      if (typeof youtube.channel !== "string" || !youtube.channel)
        out.push(`youtube.channel ${JSON.stringify(youtube.channel ?? null)} is not a channel ID`);
    }
  }
  return out;
}

export const productOrder = (cfg: Config): string[] => {
  const products = cfg.board?.products;
  return Array.isArray(products) ? products.filter((p): p is string => typeof p === "string" && Boolean(p.trim())) : [];
};

export function repoRenameOf(cfg: Config): RepoRename | null {
  const rename = cfg.repo_rename;
  if (!rename || typeof rename !== "object") return null;
  const { from, to } = rename;
  return typeof from === "string" && from.trim() && typeof to === "string" && to.trim() ? { from, to } : null;
}

export function agentStackDirOf(cfg: Config): string {
  return typeof cfg.agent_stack_dir === "string" ? cfg.agent_stack_dir.trim() : "";
}

export function foremanDirOf(cfg: Config): string | null {
  return typeof cfg.foreman_dir === "string" && cfg.foreman_dir.trim() ? cfg.foreman_dir.trim() : null;
}

export function crewModelOf(cfg: Config): string | undefined {
  return typeof cfg.crew_model === "string" && cfg.crew_model.trim() ? cfg.crew_model.trim() : undefined;
}

export function xSkillOf(cfg: Config): string | null {
  return typeof cfg.x_skill === "string" && cfg.x_skill.trim() ? cfg.x_skill.trim() : null;
}

export function claAllowlistOf(cfg: Config, env: Record<string, string | undefined> = process.env): string[] {
  const logins = Array.isArray(cfg.cla_allowlist) ? cfg.cla_allowlist : [];
  const out = new Set<string>();
  for (const login of [...logins, env.GITHUB_REPOSITORY_OWNER])
    if (typeof login === "string" && login.trim()) out.add(login.trim());
  return [...out];
}

export function fixSkillsOf(cfg: Config): FixSkills {
  const skills = object(cfg.fix_skills) ?? {};
  const skill = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  return { triage: skill(skills.triage), waiting: skill(skills.waiting), diagnosing: skill(skills.diagnosing) };
}

function validZone(tz: unknown): boolean {
  if (typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function unknownConfigKeys(cfg: unknown): string[] {
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return [];
  return Object.keys(cfg).filter((k) => !KNOWN_KEYS.has(k));
}

let cached: { stamp: number; cfg: Config } | null = null;

export function config(): Config {
  let stamp = 0;
  try {
    stamp = fs.statSync(CONFIG_PATH).mtimeMs;
  } catch {
    return {};
  }
  if (cached && cached.stamp === stamp) return cached.cfg;
  try {
    cached = { stamp, cfg: JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) as Config };
  } catch {
    return cached?.cfg ?? {};
  }
  return cached.cfg;
}

export class ConfigFileError extends Error {}

export function configToWrite(): Config {
  let text: string;
  try {
    text = fs.readFileSync(CONFIG_PATH, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new ConfigFileError(`${CONFIG_PATH} could not be read (${(e as Error).message}); nothing was written`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new ConfigFileError(
      `${CONFIG_PATH} does not parse as JSON (${(e as Error).message}); fix it by hand, nothing was written`,
    );
  }
  if (!object(raw)) throw new ConfigFileError(`${CONFIG_PATH} is not an object; fix it by hand, nothing was written`);
  return raw as Config;
}

export function writeConfig(cfg: Config) {
  writeJson(CONFIG_PATH, cfg);
  cached = null;
}

export const accountsOf = (a: BillingAccount | BillingAccount[]) => (Array.isArray(a) ? a : [a]);
