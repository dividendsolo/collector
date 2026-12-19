import path from "node:path";
import * as readline from "node:readline/promises";
import { CONFIG_PATH } from "../lib/server/paths";
import { SettingsError, saveSetting, settingsView } from "../lib/server/settings";
import type { MoneyAnswer, SettingAnswer } from "../lib/settings";

const args = process.argv.slice(2);
const folder = path.dirname(CONFIG_PATH);
let refused = false;
const valueAfter = (name: string): string | null => {
  const at = args.indexOf(name);
  return at >= 0 ? (args[at + 1] ?? "") : null;
};

const shown = (answer: SettingAnswer): string => {
  const value = answer.value;
  if (typeof value === "boolean") return value ? "on" : "off";
  if (typeof value === "string") return value || "off";
  if (!Array.isArray(value) || !value.length) return "off";
  if (typeof value[0] === "string") return (value as string[]).join(", ");
  return (value as MoneyAnswer[]).map((row) => `${row.repo}:${row.provider}`).join(", ");
};

const defaultLine = (answer: SettingAnswer): string => {
  if (answer.kind === "tick") return answer.value ? "Y/n" : "y/N";
  if (answer.kind === "secret") return answer.value ? "set, press Enter to keep" : "off, press Enter to keep";
  return shown(answer);
};

const answerOf = (answer: SettingAnswer, line: string): unknown => {
  const text = line.trim();
  switch (answer.kind) {
    case "tick":
      if (/^(y|yes|on|true|1)$/i.test(text)) return true;
      if (/^(n|no|off|false|0)$/i.test(text)) return false;
      throw new SettingsError(`${answer.id} takes yes or no`);
    case "secret":
      if (/^(n|no|off)$/i.test(text)) return false;
      return text;
    case "ticks":
    case "lines":
      return text.split(/[,\s]+/).filter(Boolean);
    case "money":
      if (/^(none|off)$/i.test(text)) return [];
      return text
        .split(/[,\s]+/)
        .filter(Boolean)
        .map((one) => {
          const [repo, provider] = one.split(":");
          return { repo, provider };
        });
    default:
      return text;
  }
};

const changed = async (answer: SettingAnswer, line: string): Promise<string | null> => {
  if (line.trim() === "") return null;
  const value = answerOf(answer, line);
  const before = JSON.stringify(answer.value);
  const after = JSON.stringify(
    answer.kind === "ticks" || answer.kind === "lines" ? [...new Set(value as string[])] : value,
  );
  if (before === after) return null;
  try {
    saveSetting(answer.id, value);
  } catch (e) {
    if (!(e instanceof SettingsError)) throw e;
    process.stderr.write(`collector settings: ${e.message}\n`);
    refused = true;
    return null;
  }
  return answer.id;
};

const main = async () => {
  if (args.includes("--help") || args.includes("-h")) {
    process.stdout.write(`collector settings: the install's answers, with the current answer as the default.

  bun run settings                 ask every question again; Enter keeps the answer
  bun run settings --show          print every answer, and change nothing
  bun run settings --set <id>=<value>
                                   save one answer with no prompt
  bun run settings --list          print the id of every answer

The answers live in config.json, and the keys and the name in the .env beside it.
The Settings page in the dashboard writes the same settings.
`);
    return;
  }

  if (args.includes("--show") || args.includes("--list")) {
    for (const answer of settingsView()) {
      if (args.includes("--list")) process.stdout.write(`${answer.id}\n`);
      else process.stdout.write(`${answer.id}\t${shown(answer)}\t${answer.question}\n`);
    }
    return;
  }

  const set = valueAfter("--set");
  if (set !== null) {
    const at = set.indexOf("=");
    if (at < 1) {
      process.stderr.write("collector settings: --set needs <id>=<value>\n");
      process.exit(2);
    }
    const answer = settingsView().find((one) => one.id === set.slice(0, at));
    if (!answer) {
      process.stderr.write(`collector settings: no install answer is named ${set.slice(0, at)}\n`);
      process.exit(2);
    }
    const id = await changed(answer, set.slice(at + 1));
    process.stdout.write(id ? `saved ${id} in ${folder}\n` : `kept ${answer.id}\n`);
    if (refused) process.exitCode = 1;
    return;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const lines = rl[Symbol.asyncIterator]();
  let saved = 0;
  for (const answer of settingsView()) {
    process.stdout.write(`${answer.question} [${defaultLine(answer)}] `);
    const { value, done } = await lines.next();
    if (done) {
      process.stdout.write("\n");
      break;
    }
    if (!process.stdin.isTTY) process.stdout.write("\n");
    if (await changed(answer, value)) saved += 1;
  }
  rl.close();
  process.stdout.write(
    saved
      ? `saved ${saved === 1 ? "1 answer" : `${saved} answers`} in ${folder}\n`
      : `every answer stays as it was in ${folder}\n`,
  );
  if (refused) process.exitCode = 1;
};

main().catch((e) => {
  process.stderr.write(`collector settings: ${e instanceof Error ? e.message : e}\n`);
  process.exit(1);
});
