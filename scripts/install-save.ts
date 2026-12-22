import fs from "node:fs";
import type { Config } from "../lib/server/config";
import type { AnswerWrite } from "../lib/server/settings";
import { STATUS_PAGES } from "../lib/vendor-pages";

interface InstallAnswers {
  container?: string;
  start_at_login?: string;
  github?: string;
  cards?: string;
  store_url?: string;
  github_repos?: string[];
  hermes?: string;
  crew?: string;
  foreman_dir?: string;
  scheduled?: string;
  machines_saved?: string[];
  machines_tried?: number;
  ssh_hosts?: string[];
  machines_failed?: string[];
  ai_answered?: number;
  ai_ticked?: string[];
  youtube?: string;
  sites_answered?: number;
  sites_ticked?: string[];
  site_urls?: string[];
  projects_answered?: number;
  projects_ticked?: string[];
  project_repos?: string[];
  vendors_answered?: number;
  vendors_ticked?: string[];
  payments_answered?: number;
  payments_ticked?: string[];
  payment_products?: string[];
}

const strings = (input: unknown): string[] =>
  Array.isArray(input) ? input.filter((one): one is string => typeof one === "string" && one.trim() !== "") : [];

const field = (token: string, nth: number): string => (token.split("|")[nth - 1] || "").trim();

const bare = (url: string): string =>
  url
    .trim()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/\/+$/, "");

const machinesNow = (cfg: Config): string[] =>
  (Array.isArray(cfg.machines) ? cfg.machines : [])
    .map((one) => (one && typeof one === "object" && typeof one.ssh === "string" ? one.ssh.trim() : ""))
    .filter(Boolean);

const sitesNow = (cfg: Config): string[] =>
  (Array.isArray(cfg.services) ? cfg.services : [])
    .map((one) => (one && typeof one.url === "string" ? one.url.trim() : ""))
    .filter(Boolean);

const answersFor = (given: InstallAnswers, cfg: Config): AnswerWrite[] => {
  const answers: AnswerWrite[] = [];
  const push = (id: string, value: unknown) => answers.push({ id, value });

  if (given.container) push("container", given.container === "yes");
  if (given.start_at_login) push("start-at-login", given.start_at_login === "yes");
  if (given.github) push("github", given.github === "yes");
  if (given.store_url) push("store-url", given.store_url);
  if (given.cards) push("cards", given.cards);
  if (!given.store_url) push("store-url", "");
  if (given.hermes) push("hermes", given.hermes === "yes");
  if (given.crew) push("crew", given.crew === "yes");
  if (given.scheduled) push("scheduled", given.scheduled === "yes");

  push("board", true);
  const repos = strings(given.github_repos);
  if (repos.length) push("github-repos", repos);
  if (given.crew === "yes" && given.foreman_dir) push("foreman-dir", given.foreman_dir);

  if (given.machines_tried) {
    const offered = new Set([
      ...strings(given.ssh_hosts),
      ...strings(given.machines_failed),
      ...strings(given.machines_saved),
    ]);
    const hosts = [...strings(given.machines_saved), ...machinesNow(cfg).filter((ssh) => !offered.has(ssh))];
    if (hosts.length || Array.isArray(cfg.machines)) push("machines", hosts);
  }

  if (given.ai_answered) push("ai", strings(given.ai_ticked));
  if (given.youtube && given.youtube.trim()) push("youtube", given.youtube.trim());

  if (given.sites_answered) {
    const picked = strings(given.sites_ticked).map((token) => ({ name: field(token, 1), url: field(token, 2) }));
    const offered = new Set(strings(given.site_urls).map(bare));
    const held = sitesNow(cfg).filter(
      (url) => !offered.has(bare(url)) && !picked.some((one) => bare(one.url) === bare(url)),
    );
    push("sites", [...picked.filter((one) => one.url), ...held]);
  }

  if (given.projects_answered) {
    const picked = strings(given.projects_ticked)
      .map((token) => field(token, 1))
      .filter(Boolean);
    const offered = new Set(strings(given.project_repos));
    const kept = Object.keys(cfg.projects && !Array.isArray(cfg.projects) ? cfg.projects : {}).filter(
      (repo) => !offered.has(repo) && !picked.includes(repo),
    );
    push("projects", [...new Set([...picked, ...kept])]);
  }

  if (given.vendors_answered) {
    const slugs = strings(given.vendors_ticked).map(
      (token) => STATUS_PAGES.find((page) => page.url === field(token, 3))?.slug || "",
    );
    push("vendors", [...new Set(slugs.filter(Boolean))]);
  }

  if (given.payments_answered) {
    const picked = strings(given.payments_ticked)
      .map((token) => ({ repo: field(token, 1), provider: field(token, 2), key: field(token, 3) }))
      .filter((row) => row.repo && row.provider);
    push("money", picked);
  }

  return answers;
};

const main = async () => {
  const at = process.argv[2];
  if (at && !process.env.COLLECTOR_CONFIG) process.env.COLLECTOR_CONFIG = at;
  let given: InstallAnswers;
  try {
    given = JSON.parse(fs.readFileSync(0, "utf8")) as InstallAnswers;
  } catch (e) {
    process.stderr.write(`collector install: the answers are not JSON: ${(e as Error).message}\n`);
    process.exit(1);
  }
  try {
    const { configToWrite } = await import("../lib/server/config");
    const { saveAnswers } = await import("../lib/server/settings");
    saveAnswers(answersFor(given, configToWrite()));
  } catch (e) {
    process.stderr.write(`collector install: ${e instanceof Error ? e.message : e}\n`);
    process.exit(1);
  }
};

main();
