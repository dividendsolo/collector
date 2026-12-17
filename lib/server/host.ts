import os from "node:os";
import path from "node:path";

export const SSH = [
  "ssh",
  "-o",
  "BatchMode=yes",
  "-o",
  "IgnoreUnknown=UseKeychain",
  "-o",
  "ConnectTimeout=5",
  "-o",
  "ControlMaster=auto",
  "-o",
  `ControlPath=${path.join(os.tmpdir(), "collector-%r@%h")}`,
  "-o",
  "ControlPersist=300",
];

const HOST_HOP = ["-o", "StrictHostKeyChecking=accept-new"];

export const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export const hostSsh = () => process.env.COLLECTOR_LOCAL_SSH || "";

export const overSsh = (target: string, toHost: boolean, remote: string[]): string[] => [
  ...SSH,
  ...(toHost ? HOST_HOP : []),
  target,
  ...remote,
];

export function onHost(cmd: string[]): string[] {
  const target = hostSsh();
  return target ? overSsh(target, true, cmd.map(shellQuote)) : cmd;
}

const HOST_PATH = "$HOME/.bun/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH";

export const hostBinShell = `PATH="${HOST_PATH}" exec "$@"`;

export const onHostBin = (cmd: string[]) => (hostSsh() ? onHost(["/bin/sh", "-c", hostBinShell, "--", ...cmd]) : cmd);

export const onHostTmux = (args: string[]) => onHostBin(["tmux", ...args]);
