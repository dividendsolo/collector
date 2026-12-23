import fs from "node:fs";
import {
  AI_LABELS,
  CHANNEL_OK,
  HOST_OK,
  MONEY_PROVIDERS,
  type MoneyAnswer,
  NAME_OK,
  paymentKey,
  REPO_OK,
  SERVICE_FIELDS,
  type SettingAnswer,
  SITE_OK,
} from "../settings";
import { STATUS_PAGES } from "../vendor-pages";
import { installedAgents, readAgentSetting, whereChoices, writeAgentSetting } from "./agents";
import { readableProviders } from "./ai";
import {
  type BillingAccount,
  type Board,
  CARDS_KINDS,
  type Config,
  config,
  configToWrite,
  projectRepos,
  type Service,
  type StoreSource,
  type Vendor,
  writeConfig,
} from "./config";
import { parseEnv } from "./env";
import { ENV_PATH } from "./paths";
import { saveStateText } from "./state-file";

export class SettingsError extends Error {}

const STORE_KEY = "CARD_STORE_KEY";
const OWNER_KEY = "COLLECTOR_OWNER";

const BOARD_FIRST: Board = {
  lanes: { "needs-triage": null, "needs-info": null, "ready-for-agent": null, "code-review": null },
  priorities: { P0: "P0", P1: "P1", P2: "P2" },
  interval: 10,
};

const envText = (): string => {
  try {
    return fs.readFileSync(ENV_PATH, "utf8");
  } catch {
    return "";
  }
};

const readEnv = (): Record<string, string> => parseEnv(envText());

const writeEnv = (changes: Record<string, string | null>) => {
  const names = Object.keys(changes);
  if (!names.length) return;
  const kept = envText()
    .split("\n")
    .filter((line) => !names.some((name) => line.startsWith(`${name}=`)));
  while (kept.length && kept[kept.length - 1] === "") kept.pop();
  for (const name of names) {
    const value = changes[name];
    if (value !== null) kept.push(`${name}=${value}`);
  }
  saveStateText(ENV_PATH, `${kept.join("\n")}\n`, 0o600);
};

const on = (v: unknown, fallback: boolean): boolean => (v === "yes" ? true : v === "no" ? false : fallback);

const text = (v: unknown, id: string): string => {
  if (typeof v !== "string") throw new SettingsError(`${id} needs a value`);
  return v.trim();
};

const tick = (v: unknown, id: string): boolean => {
  if (typeof v !== "boolean") throw new SettingsError(`${id} is a tick: yes or no`);
  return v;
};

const lines = (v: unknown, id: string, ok: RegExp, why: string): string[] => {
  if (!Array.isArray(v)) throw new SettingsError(`${id} is a list, one on each line`);
  const out = v.map((one) => (typeof one === "string" ? one.trim() : "")).filter(Boolean);
  for (const one of out) if (!ok.test(one)) throw new SettingsError(`${id}: ${one} is not ${why}`);
  return [...new Set(out)];
};

const picks = (v: unknown, id: string, allowed: string[]): string[] => {
  if (!Array.isArray(v)) throw new SettingsError(`${id} is a list of the ticked ones`);
  const out = v.map((one) => (typeof one === "string" ? one : ""));
  for (const one of out)
    if (!allowed.includes(one))
      throw new SettingsError(`${id}: ${one || "an empty answer"} is not one of ${allowed.join(", ")}`);
  return [...new Set(out)];
};

const vendorsNow = (cfg: Config): string[] => {
  const pages = Array.isArray(cfg.vendors) ? cfg.vendors : [];
  return STATUS_PAGES.filter((page) => pages.some((v) => v && typeof v === "object" && v.url === page.url)).map(
    (page) => page.slug,
  );
};

const moneyNow = (cfg: Config): MoneyAnswer[] => {
  const billing = cfg.billing && typeof cfg.billing === "object" && !Array.isArray(cfg.billing) ? cfg.billing : {};
  return Object.entries(billing).flatMap(([repo, accounts]) =>
    (Array.isArray(accounts) ? accounts : [accounts]).map((account: BillingAccount) => ({
      repo,
      provider: account.provider,
      key: account.key,
    })),
  );
};

const localMachine = (cfg: Config): string => {
  const machines = Array.isArray(cfg.machines) ? cfg.machines : [];
  const here = machines.find((m) => m && typeof m === "object" && !m.ssh);
  return (here && typeof here.name === "string" && here.name.trim()) || "this machine";
};

const aiNow = (cfg: Config): string[] =>
  (Array.isArray(cfg.aiProviders) ? cfg.aiProviders : []).filter((slug) => typeof slug === "string");

const agentAnswers = (): SettingAnswer[] => {
  const setting = readAgentSetting();
  const agents = installedAgents();
  const where = whereChoices();
  return [
    {
      id: "agent",
      question: "Which agent should the buttons run?",
      shows: "Debug and fix, Acknowledge and Start open this agent with the card or job prompt",
      kind: "pick",
      value: setting.agent || agents[0]?.id || "",
      choices: agents.map((a) => ({ value: a.id, label: a.label })),
      note: agents.length ? undefined : "No agent CLI is on PATH on this Mac.",
    },
    {
      id: "agent-where",
      question: "Where should the agent open?",
      shows: "A new window on this Mac, in the terminal or desktop app you pick",
      kind: "pick",
      value: setting.where || where[0]?.value || "",
      choices: where,
      note: "Desktop apps open with the prompt copied to the clipboard; terminal windows run the agent with the prompt already filled in.",
    },
  ];
};

export function settingsView(cfg: Config = config(), env: Record<string, string> = readEnv()): SettingAnswer[] {
  const readable = readableProviders();
  const aiChoices = readable.map((slug) => ({ value: slug, label: AI_LABELS[slug] || slug }));
  return [
    {
      id: "container",
      question: "Run Collector in a container?",
      shows: "Collector runs in Kiri, and the page reads it there",
      kind: "tick",
      value: cfg.container === "yes",
      note: "Takes effect the next time Collector starts.",
    },
    {
      id: "start-at-login",
      question: "Start Collector when you log in?",
      shows: "Collector starts itself at every login",
      kind: "tick",
      value: cfg.start_at_login === "yes",
      note: "Takes effect the next time Collector starts.",
    },
    {
      id: "github",
      question: "Use the GitHub account gh is signed in to?",
      shows: "Cards, pull requests, merges, CI and deploys from GitHub",
      kind: "tick",
      value: on(cfg.github, true),
    },
    {
      id: "cards",
      question: "Where do the cards live?",
      shows: "The board's cards",
      kind: "pick",
      value: typeof cfg.cards === "string" && CARDS_KINDS.includes(cfg.cards) ? cfg.cards : "local",
      choices: [
        { value: "local", label: "a card store on this Mac" },
        ...(on(cfg.github, true) ? [{ value: "github", label: "GitHub issues" }] : []),
        { value: "server", label: "a card store on a server you run" },
      ],
    },
    {
      id: "store-url",
      question: "The card store's address",
      shows: "The store the board reads when the cards live on a server",
      kind: "text",
      value: typeof cfg.store?.url === "string" ? cfg.store.url : "",
    },
    {
      id: "store-key",
      question: "This machine's key for that store",
      shows: "This machine's key for the store, kept in .env",
      kind: "secret",
      value: Boolean(env[(cfg.store && cfg.store.key) || STORE_KEY]),
    },
    {
      id: "hermes",
      question: "Monitor the Hermes cron jobs and profiles found here?",
      shows: "The Cron Jobs page, the profiles and the Hermes gateway row",
      kind: "tick",
      value: on(cfg.hermes, true),
    },
    {
      id: "crew",
      question: "Monitor the crew's build and review agents?",
      shows: "The Crew page",
      kind: "tick",
      value: on(cfg.crew, true),
    },
    {
      id: "scheduled",
      question: "Monitor your own launchd and crontab jobs?",
      shows: "Your own launchd and crontab jobs",
      kind: "tick",
      value: on(cfg.scheduled, true),
    },
    {
      id: "machines",
      question: "Do you have a VPS, a server or another computer you want Collector to watch?",
      shows: "One row per machine, and the jobs and services on each",
      kind: "lines",
      value: (Array.isArray(cfg.machines) ? cfg.machines : [])
        .filter((m) => m && typeof m.ssh === "string" && m.ssh)
        .map((m) => String(m.ssh)),
      note: "One ssh host on each line: the name in ~/.ssh/config, or user@host.",
    },
    {
      id: "ai",
      question: "Show usage from your AI providers?",
      shows: "The AI usage rows",
      kind: "ticks",
      value: aiNow(cfg).filter((slug) => readable.includes(slug)),
      choices: aiChoices,
    },
    ...SERVICE_FIELDS.map(
      (field): SettingAnswer => ({
        id: `service-${field.id}`,
        question: `Paste ${field.hint}`,
        shows: field.shows,
        kind: "secret",
        value: Boolean(env[field.env]),
      }),
    ),
    {
      id: "youtube",
      question: "Your YouTube channel's ID",
      shows: "Your channel's views and subscribers",
      kind: "text",
      value: cfg.youtube && typeof cfg.youtube.channel === "string" ? cfg.youtube.channel : "",
      note: "It starts with UC and is 24 characters. Leave it empty to chart no channel.",
    },
    {
      id: "sites",
      question: "Which sites should Collector watch?",
      shows: "One row per site, opened once a minute",
      kind: "lines",
      value: (Array.isArray(cfg.services) ? cfg.services : [])
        .map((s) => (s && typeof s.url === "string" ? s.url : ""))
        .filter(Boolean),
      note: "One site on each line: a domain name or an https:// address.",
    },
    {
      id: "projects",
      question: "Which repos are products?",
      shows: "One row per product on the Projects page",
      kind: "lines",
      value: projectRepos(cfg),
      note: "One owner/name on each line.",
    },
    {
      id: "vendors",
      question: "Which status pages should Collector watch?",
      shows: "The status-page rows and their warnings",
      kind: "ticks",
      value: vendorsNow(cfg),
      choices: STATUS_PAGES.map((page) => ({ value: page.slug, label: page.name })),
    },
    {
      id: "money",
      question: "Do any of your products take payments?",
      shows: "Each product's money in, on its Project row",
      kind: "money",
      value: moneyNow(cfg),
      choices: projectRepos(cfg).map((repo) => ({ value: repo, label: repo })),
    },
    {
      id: "name",
      question: "What is your first name?",
      shows: "Your name in the Inbox and on every card the page moves",
      kind: "text",
      value: env[OWNER_KEY] || "",
    },
    ...agentAnswers(),
  ];
}

type Changes = Record<string, string | null>;

const secretValue = (value: unknown): string | null | undefined => {
  if (value === true) return undefined;
  if (value === false || value === "" || value === null || value === undefined) return null;
  if (typeof value !== "string") throw new SettingsError("a key is a line of text, or off");
  const key = value.trim();
  if (!key) return null;
  if (/\s/.test(key)) throw new SettingsError("a key has no spaces in it");
  return key;
};

const setSecret = (changes: Changes, name: string, value: unknown) => {
  const change = secretValue(value);
  if (change !== undefined) changes[name] = change;
};

const KEY_NAME = /^[A-Z][A-Z0-9_]*$/;

const moneyValue = (value: unknown, cfg: Config, changes: Changes): MoneyAnswer[] => {
  if (!Array.isArray(value)) throw new SettingsError("money is a list of a product and its provider");
  const repos = projectRepos(cfg);
  const held = moneyNow(cfg);
  const out: MoneyAnswer[] = [];
  for (const row of value) {
    const one = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
    const repo = typeof one.repo === "string" ? one.repo.trim() : "";
    const provider = typeof one.provider === "string" ? one.provider.trim() : "";
    if (!repos.includes(repo))
      throw new SettingsError(`money: ${repo || "an empty product"} is not one of your products`);
    if (!(MONEY_PROVIDERS as readonly string[]).includes(provider))
      throw new SettingsError("money: a product takes payments through stripe or polar");
    const named = typeof one.key === "string" && KEY_NAME.test(one.key.trim()) ? one.key.trim() : "";
    const key =
      named || held.find((h) => h.repo === repo && h.provider === provider)?.key || paymentKey(repo, provider);
    if (one.secret !== undefined) setSecret(changes, key, one.secret);
    out.push({ repo, provider, key });
  }
  return out.filter((row, i) => out.findIndex((one) => one.repo === row.repo && one.provider === row.provider) === i);
};

const siteUrl = (site: string) => (/^[a-z]+:\/\//.test(site) ? site : `https://${site}`);

const siteName = (site: string) =>
  site
    .replace(/^[a-z]+:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/^www\./, "");

const entryOf = (cfg: Config, repo: string): Record<string, unknown> => {
  const projects = cfg.projects;
  const entry = projects && !Array.isArray(projects) ? projects[repo] : undefined;
  return (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
};

export type SiteAnswer = string | { name?: string; url?: string };

const sitePick = (one: SiteAnswer): { name: string; url: string } => {
  if (typeof one === "string") {
    const site = one.trim();
    if (!site) throw new SettingsError("sites: an empty answer is not a site");
    if (!SITE_OK.test(site)) throw new SettingsError(`sites: ${site} is not a domain name or an https:// address`);
    const url = siteUrl(site);
    return { name: siteName(url), url };
  }
  const row = (one && typeof one === "object" ? one : {}) as Record<string, unknown>;
  const site = typeof row.url === "string" ? row.url.trim() : "";
  if (!site || !SITE_OK.test(site))
    throw new SettingsError(`sites: ${site || "an empty answer"} is not a domain name or an https:// address`);
  const url = siteUrl(site);
  const name = typeof row.name === "string" && row.name.trim() ? row.name.trim() : siteName(url);
  return { name, url };
};

const machinesAfter = (cfg: Config, hosts: string[]): Config["machines"] => {
  const before = (Array.isArray(cfg.machines) ? cfg.machines : []).filter((m) => m && typeof m === "object");
  const here = before.find((m) => !m.ssh) || { name: localMachine(cfg) };
  const wanted = new Set(hosts);
  const remotes = before.filter((m) => typeof m.ssh === "string" && m.ssh && wanted.has(m.ssh));
  const added = hosts.filter((ssh) => !remotes.some((m) => m.ssh === ssh)).map((ssh) => ({ name: ssh, ssh }));
  return [here, ...remotes, ...added];
};

const aiAfter = (cfg: Config, slugs: string[], readable: string[]): string[] => {
  const kept = aiNow(cfg).filter((slug) => !readable.includes(slug) || slugs.includes(slug));
  return [...kept, ...slugs.filter((slug) => !kept.includes(slug))];
};

const sitesAfter = (cfg: Config, answers: SiteAnswer[]): Service[] => {
  const before = (Array.isArray(cfg.services) ? cfg.services : []).filter((s) => s && typeof s === "object");
  return answers.map((answer) => {
    const pick = sitePick(answer);
    return before.find((s) => s.url === pick.url) ?? pick;
  });
};

const vendorsAfter = (cfg: Config, slugs: string[]): Vendor[] => {
  const before = (Array.isArray(cfg.vendors) ? cfg.vendors : []).filter((v) => v && typeof v === "object");
  const wanted = new Set(STATUS_PAGES.filter((page) => slugs.includes(page.slug)).map((page) => page.url));
  const offered = new Set(STATUS_PAGES.map((page) => page.url));
  const kept = before.filter((v) => typeof v.url !== "string" || !offered.has(v.url) || wanted.has(v.url));
  const added = STATUS_PAGES.filter((page) => wanted.has(page.url) && !kept.some((v) => v.url === page.url)).map(
    (page) => ({
      name: page.name,
      url: page.url,
      attention: true,
      criticality: page.criticality,
      ...(page.feed ? { feed: page.feed } : {}),
      ...(page.probe ? { probe: page.probe } : {}),
    }),
  );
  return [...kept, ...added];
};

const billingAfter = (cfg: Config, rows: MoneyAnswer[]): Record<string, BillingAccount[]> => {
  const before = cfg.billing && typeof cfg.billing === "object" && !Array.isArray(cfg.billing) ? cfg.billing : {};
  const held = (repo: string): BillingAccount[] => {
    const accounts = before[repo];
    const list = Array.isArray(accounts) ? accounts : accounts ? [accounts] : [];
    return list.filter((one): one is BillingAccount => Boolean(one && typeof one === "object"));
  };
  const out: Record<string, BillingAccount[]> = {};
  for (const row of rows) {
    const account = held(row.repo).find((one) => one.provider === row.provider);
    out[row.repo] = [
      ...(out[row.repo] ?? []),
      account ? { ...account, key: row.key } : { provider: row.provider, key: row.key },
    ];
  }
  return out;
};

const applyAnswer = (cfg: Config, env: Record<string, string>, changes: Changes, id: string, value: unknown) => {
  const service = SERVICE_FIELDS.find((field) => id === `service-${field.id}`);
  const serviceKey = service ? service.env : "";
  switch (true) {
    case id === "agent": {
      const pick = text(value, id);
      if (!installedAgents().some((a) => a.id === pick))
        throw new SettingsError(`agent: ${pick} is not an agent CLI installed on this Mac`);
      writeAgentSetting({ agent: pick });
      break;
    }
    case id === "agent-where": {
      const pick = text(value, id);
      if (!whereChoices().some((c) => c.value === pick))
        throw new SettingsError(`agent-where: ${pick} is not installed on this Mac`);
      writeAgentSetting({ where: pick });
      break;
    }
    case id === "container":
      cfg.container = tick(value, id) ? "yes" : "no";
      break;
    case id === "start-at-login":
      cfg.start_at_login = tick(value, id) ? "yes" : "no";
      break;
    case id === "github": {
      const yes = tick(value, id);
      cfg.github = yes ? "yes" : "no";
      if (!yes && cfg.cards === "github") cfg.cards = "local";
      break;
    }
    case id === "cards": {
      const pick = text(value, id);
      if (!(CARDS_KINDS as readonly string[]).includes(pick))
        throw new SettingsError(`cards: ${pick} is not one of ${CARDS_KINDS.join(", ")}`);
      if (pick === "github" && cfg.github === "no")
        throw new SettingsError(
          "GitHub issues need the GitHub answer: turn GitHub on first, or keep the cards on this Mac",
        );
      if (pick === "server" && !(typeof cfg.store?.url === "string" && env[cfg.store?.key || STORE_KEY]))
        throw new SettingsError("A card store on a server needs its address and this machine's key");
      cfg.cards = pick as Config["cards"];
      break;
    }
    case id === "store-url": {
      const url = text(value, id);
      if (!url) {
        if (cfg.store && (cfg.cards === "local" || cfg.cards === "server"))
          throw new SettingsError("the cards live in that store: move the cards to GitHub issues before taking it out");
        delete cfg.store;
        break;
      }
      if (!/^https?:\/\/\S+$/.test(url)) throw new SettingsError("the store's address starts with http:// or https://");
      const held: Partial<StoreSource> = cfg.store && typeof cfg.store === "object" ? cfg.store : {};
      cfg.store = { ...held, url: url.replace(/\/$/, ""), key: held.key || STORE_KEY };
      break;
    }
    case id === "store-key":
      setSecret(changes, (cfg.store && cfg.store.key) || STORE_KEY, value);
      break;
    case id === "hermes":
    case id === "crew":
    case id === "scheduled":
      cfg[id] = tick(value, id) ? "yes" : "no";
      break;
    case id === "board":
      if (cfg.cards === "github" && !cfg.store && !cfg.board) cfg.board = { ...BOARD_FIRST };
      break;
    case id === "github-repos": {
      const repos = lines(value, id, REPO_OK, "owner/name");
      if (cfg.cards === "github" && repos.length && !cfg.board?.label_repos?.length)
        cfg.board = { ...(cfg.board ?? BOARD_FIRST), label_repos: repos };
      break;
    }
    case id === "foreman-dir": {
      const dir = text(value, id);
      if (cfg.crew === "yes" && dir) cfg.foreman_dir = dir;
      break;
    }
    case id === "machines": {
      const hosts = lines(value, id, HOST_OK, "an ssh host");
      cfg.machines = machinesAfter(cfg, hosts);
      break;
    }
    case id === "ai": {
      const readable = readableProviders();
      const slugs = picks(value, id, readable);
      const next = aiAfter(cfg, slugs, readable);
      if (next.length) cfg.aiProviders = next;
      else delete cfg.aiProviders;
      break;
    }
    case serviceKey !== "":
      setSecret(changes, serviceKey, value);
      break;
    case id === "youtube": {
      const channel = text(value, id);
      const before = cfg.youtube && typeof cfg.youtube === "object" ? cfg.youtube : {};
      if (!channel) {
        const rest = { ...before };
        delete rest.channel;
        if (Object.keys(rest).length) cfg.youtube = rest;
        else delete cfg.youtube;
      } else {
        if (!CHANNEL_OK.test(channel))
          throw new SettingsError("a YouTube channel ID is 24 characters and starts with UC");
        cfg.youtube = { ...before, machine: before.machine || localMachine(cfg), channel };
      }
      break;
    }
    case id === "sites": {
      if (!Array.isArray(value)) throw new SettingsError("sites is a list, one on each line");
      const next = sitesAfter(cfg, value as SiteAnswer[]);
      if (next.length) cfg.services = next;
      else delete cfg.services;
      break;
    }
    case id === "projects": {
      const repos = lines(value, id, REPO_OK, "owner/name");
      if (repos.length) cfg.projects = Object.fromEntries(repos.map((repo) => [repo, entryOf(cfg, repo)]));
      else delete cfg.projects;
      break;
    }
    case id === "vendors": {
      const slugs = picks(
        value,
        id,
        STATUS_PAGES.map((page) => page.slug),
      );
      const next = vendorsAfter(cfg, slugs);
      if (next.length) cfg.vendors = next;
      else delete cfg.vendors;
      break;
    }
    case id === "money": {
      const rows = moneyValue(value, cfg, changes);
      const named = new Set(rows.map((row) => row.repo));
      const offered = new Set(projectRepos(cfg));
      const before = cfg.billing && typeof cfg.billing === "object" && !Array.isArray(cfg.billing) ? cfg.billing : {};
      const kept: Record<string, BillingAccount[]> = {};
      for (const [repo, accounts] of Object.entries(before)) {
        if (named.has(repo) || offered.has(repo)) continue;
        const list = (Array.isArray(accounts) ? accounts : [accounts]).filter((one): one is BillingAccount =>
          Boolean(one && typeof one === "object"),
        );
        if (list.length) kept[repo] = list;
      }
      const billing = { ...kept, ...billingAfter(cfg, rows) };
      if (Object.keys(billing).length) cfg.billing = billing;
      else delete cfg.billing;
      break;
    }
    case id === "name": {
      const name = text(value, id);
      if (!NAME_OK.test(name)) throw new SettingsError("a first name is one word of letters");
      changes[OWNER_KEY] = name;
      break;
    }
    default:
      throw new SettingsError(`no install answer is named ${id}`);
  }
};

export interface AnswerWrite {
  id: string;
  value: unknown;
}

export function saveAnswers(answers: AnswerWrite[]): SettingAnswer[] {
  const cfg = configToWrite();
  const env = readEnv();
  const changes: Changes = {};
  for (const answer of answers) applyAnswer(cfg, env, changes, answer.id, answer.value);
  writeConfig(cfg);
  writeEnv(changes);
  return settingsView();
}

export function saveSetting(id: string, value: unknown): SettingAnswer[] {
  return saveAnswers([{ id, value }]);
}
