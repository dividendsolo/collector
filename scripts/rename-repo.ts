import fs from "node:fs";
import { renamedRepo, renamedStages } from "../lib/rename-repo";
import type { Config } from "../lib/server/config";
import { configToWrite, repoRenameOf, writeConfig } from "../lib/server/config";
import { CONFIG_PATH, STAGES_PATH } from "../lib/server/paths";
import { readStageFile } from "../lib/server/stages";
import { StateFileError } from "../lib/server/state-file";

function renameConfig(): boolean {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.log(`no config at ${CONFIG_PATH}, nothing to rename`);
    return true;
  }
  let cfg: Config;
  try {
    cfg = configToWrite();
  } catch (e) {
    if (!(e instanceof StateFileError)) throw e;
    console.error(e.message);
    return false;
  }
  const rename = repoRenameOf(cfg);
  if (!rename) {
    console.log(`${CONFIG_PATH}: no repo_rename, nothing to write`);
    return true;
  }
  const renamed = renamedRepo(cfg);
  if (renamed.problem) {
    console.error(`${CONFIG_PATH}: ${renamed.problem}; nothing was written`);
    return false;
  }
  if (!renamed.changed.length) {
    console.log(`${CONFIG_PATH}: already ${rename.to}, nothing to write`);
    return true;
  }
  writeConfig(renamed.cfg);
  console.log(`${CONFIG_PATH}: ${renamed.changed.join(", ")} now ${rename.to}`);
  return true;
}

function renameStages(): boolean {
  if (!fs.existsSync(STAGES_PATH)) {
    console.log(`no stages at ${STAGES_PATH}, nothing to rename`);
    return true;
  }
  let cfg: Config;
  try {
    cfg = configToWrite();
  } catch (e) {
    if (!(e instanceof StateFileError)) throw e;
    console.error(e.message);
    return false;
  }
  const rename = repoRenameOf(cfg);
  if (!rename) {
    console.log(`${STAGES_PATH}: no repo_rename, nothing to write`);
    return true;
  }
  const file = readStageFile(STAGES_PATH);
  if (!file.repos) {
    console.error(`${STAGES_PATH}: ${file.why ?? "unreadable"}; nothing was written`);
    return false;
  }
  const renamed = renamedStages(file.repos, rename);
  if (renamed.problem) {
    console.error(`${STAGES_PATH}: ${renamed.problem}; nothing was written`);
    return false;
  }
  if (!renamed.changed) {
    console.log(`${STAGES_PATH}: already ${rename.to}, nothing to write`);
    return true;
  }
  fs.writeFileSync(STAGES_PATH, `${JSON.stringify(renamed.stages, null, 2)}\n`);
  console.log(`${STAGES_PATH}: its stage entry now ${rename.to}`);
  return true;
}

const configDone = renameConfig();
const stagesDone = renameStages();
process.exit(configDone && stagesDone ? 0 : 1);
