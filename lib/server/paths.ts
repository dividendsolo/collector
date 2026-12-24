import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const ROOT = process.cwd();
export const HOME = os.homedir();

export const expandHome = (p: string) => (p.startsWith("~") ? path.join(HOME, p.slice(1)) : p);

const configEnv = process.env.COLLECTOR_CONFIG ? expandHome(process.env.COLLECTOR_CONFIG) : null;
const stateEnv = process.env.COLLECTOR_STATE_DIR ? expandHome(process.env.COLLECTOR_STATE_DIR) : null;

const checkoutHolding = (dir: string): string | null => {
  let at = path.resolve(dir);
  for (;;) {
    if (fs.existsSync(path.join(at, "collect.py")) && fs.existsSync(path.join(at, ".git"))) return at;
    const up = path.dirname(at);
    if (up === at) return null;
    at = up;
  }
};

const stateDir = (): string => {
  const named = stateEnv ?? (configEnv ? path.dirname(configEnv) : null);
  const dir = named ?? path.join(HOME, ".collector");
  const checkout = checkoutHolding(dir);
  if (!checkout) return dir;
  const source = stateEnv
    ? `COLLECTOR_STATE_DIR resolved to ${dir}`
    : configEnv
      ? `COLLECTOR_CONFIG is ${configEnv}, so its folder ${dir} would hold the state`
      : `the default state folder ${dir}`;
  throw new Error(
    `${source}, which is inside the checkout ${checkout}; Collector keeps its state outside a checkout, or two servers write two different briefs histories. Set COLLECTOR_STATE_DIR to a folder outside it.`,
  );
};

export const STATE_DIR = stateDir();

export const CONFIG_PATH = configEnv || path.join(STATE_DIR, "config.json");
export const STAGES_PATH = path.join(ROOT, "stages.json");
export const STAGES_EXAMPLE_PATH = path.join(ROOT, "stages.example.json");
export const PROPOSALS_PATH = path.join(STATE_DIR, "proposals.json");
export const BRIEFS_PATH = path.join(STATE_DIR, "briefs.json");
export const INBOX_PATH = path.join(STATE_DIR, "inbox.json");
export const JOG_RUNS_PATH = path.join(STATE_DIR, "jog-runs.json");
export const FULL_ROASTS_PATH = path.join(STATE_DIR, "full-roasts.json");
export const ROAST_TRIES_PATH = path.join(STATE_DIR, "roast-tries.json");
export const FOCUS_PATH = path.join(STATE_DIR, "focus.json");
export const FIXED_JOBS_PATH = path.join(STATE_DIR, "fixed-jobs.json");
export const CARD_SESSIONS_PATH = path.join(STATE_DIR, "session-cards.json");
export const ENV_PATH = process.env.COLLECTOR_ENV || path.join(ROOT, ".env");
export const HERMES_HOME = path.join(HOME, ".hermes");

export const COLLECT = path.join(ROOT, "collect.py");
export const READERS = [
  "crontab",
  "docker",
  "epoch",
  "hermes",
  "hermes_db",
  "hermes_jobs",
  "inbox",
  "job_log",
  "launchd",
  "network",
  "notices",
  "plain",
  "arch_review",
  "replay",
  "sshd",
  "ufw",
  "briefs",
  "foreman_runs",
  "run_effects",
  "tools",
  "watch",
].map((name) => path.join(ROOT, "readers", `${name}.py`));
export const FALLBACKS = path.join(ROOT, "fallbacks.py");
