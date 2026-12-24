#!/usr/bin/env bun
import { config } from "../lib/server/config";
import { PAGEROAST_KEY, roastKey, roastSites, runFullRoast } from "../lib/server/full-roast";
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

const key = roastKey();
if (!key) {
  console.error(`[full-roast] no ${PAGEROAST_KEY} in this checkout's .env`);
  process.exit(1);
}

let failed = 0;
await Promise.all(
  picked.map(async (s) => {
    try {
      await runFullRoast(cfg, s.url, key);
      say(`${s.name} ${s.url}: done`);
    } catch (e) {
      failed++;
      say(`${s.name} ${s.url} failed: ${(e as Error).message}`);
    }
  }),
);

say(`${picked.length} sites, ${failed} failed`);
process.exit(failed ? 1 : 0);
