import fs from "node:fs";
import path from "node:path";
import { agentStackDirOf, type Config, config } from "./config";
import { expandHome } from "./paths";

export const GH_CALLER = "collector";

export const githubOff = (cfg: Config = config()): boolean => cfg.github === "no";

export const shimDir = (base: NodeJS.ProcessEnv = process.env, cfg: Config = config()): string => {
  if (base.COLLECTOR_GH_BIN) return base.COLLECTOR_GH_BIN;
  const dir = agentStackDirOf(cfg);
  return dir ? path.join(expandHome(dir), "vps", "bin") : "";
};

export function commandEnv(cmd: string, base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const dir = shimDir(base);
  if (!dir || path.basename(cmd) !== "gh" || !base.PATH || !fs.existsSync(path.join(dir, "gh"))) return base;
  const rest = base.PATH.split(path.delimiter).filter((d) => d && d !== dir);
  return { ...base, PATH: [dir, ...rest].join(path.delimiter), GH_CALLER };
}
