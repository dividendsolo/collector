#!/usr/bin/env bun
import { config } from "../lib/server/config";
import { hermesEnv, secret } from "../lib/server/env";
import {
  fullPrompt,
  PROMPT_FILE,
  PROMPT_REPO_ENV,
  ROAST_MODEL,
  roastSites,
  runFullRoast,
} from "../lib/server/full-roast";
import { CONFIG_PATH } from "../lib/server/paths";

const argv = process.argv.slice(2);
const optionValue = (name: string) => {
  const i = argv.indexOf(name);
  return i < 0 ? "" : (argv[i + 1] ?? "");
};

const say = (line: string) => console.log(`[full-roast] ${line}`);

const cfg = config();
const sites = roastSites(cfg);
if (!sites.length) {
  console.error(`[full-roast] no services in ${CONFIG_PATH}`);
  process.exit(1);
}

if (argv.includes("--list")) {
  for (const s of sites) say(`${s.name} ${s.url}`);
  process.exit(0);
}

const only = optionValue("--site");
const picked = only ? sites.filter((s) => s.name === only) : sites;
if (!picked.length) {
  console.error(`[full-roast] ${only} is not a service in ${CONFIG_PATH}`);
  process.exit(1);
}

const key = secret("ANTHROPIC_API_KEY") || hermesEnv().ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY || "";
if (!key) {
  console.error("[full-roast] no ANTHROPIC_API_KEY in this checkout's .env or in ~/.hermes/.env");
  process.exit(1);
}

const repo = secret(PROMPT_REPO_ENV) || hermesEnv()[PROMPT_REPO_ENV] || process.env[PROMPT_REPO_ENV] || "";
if (!repo && !process.env.COLLECTOR_FULL_PROMPT) {
  console.error(
    `[full-roast] nothing names ${PROMPT_FILE}: set ${PROMPT_REPO_ENV} in this checkout's .env or in ~/.hermes/.env (the repo that holds it), or COLLECTOR_FULL_PROMPT (a local copy)`,
  );
  process.exit(1);
}

const system = await fullPrompt(repo);
let failed = 0;
let sent = 0;
let written = 0;

for (const s of picked) {
  try {
    const { usage } = await runFullRoast(cfg, s.url, key, system);
    sent += usage.input_tokens ?? 0;
    written += usage.output_tokens ?? 0;
    say(`${s.name} ${s.url}: ${usage.input_tokens ?? "?"} in, ${usage.output_tokens ?? "?"} out`);
  } catch (e) {
    failed++;
    say(`${s.name} ${s.url} failed: ${(e as Error).message}`);
  }
}

say(`${picked.length} sites, ${ROAST_MODEL}, ${sent} in and ${written} out tokens, ${failed} failed`);
process.exit(failed ? 1 : 0);
