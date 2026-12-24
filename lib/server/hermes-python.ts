import path from "node:path";
import { onHost } from "./host";
import { expandHome, HERMES_HOME } from "./paths";
import { type run, runText } from "./run";

const OLD_PYTHON = path.join(HERMES_HOME, "hermes-agent", "venv", "bin", "python");

const START = `
import os, sys
sys.path.insert(0, os.path.expanduser("~/.hermes/hermes-agent"))
os.chdir(sys.path[0])
try:
    import hermes_bootstrap
except ImportError:
    pass
`;

export function pythonOf(runtime: string): string {
  try {
    const cmd = JSON.parse(runtime);
    return Array.isArray(cmd) && typeof cmd[0] === "string" && cmd[0] ? cmd[0] : OLD_PYTHON;
  } catch {
    return OLD_PYTHON;
  }
}

export async function hermesPython<T>(
  script: string,
  runJson: typeof run,
  read: typeof runText = runText,
): Promise<[T | null, string | null]> {
  const asked = await read(onHost([expandHome("~/.local/bin/hermes"), "--print-runtime-command"]), {
    timeout: 15,
    attempts: 1,
  });
  return runJson<T>(onHost([pythonOf(asked.ok ? asked.stdout : ""), "-c", START + script]), { timeout: 30 });
}
