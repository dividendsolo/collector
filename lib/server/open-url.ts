import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { onHostBin } from "@/lib/server/host";

const run = promisify(execFile);

export function isXReply(url: unknown): url is string {
  if (typeof url !== "string") return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "x.com" && u.pathname === "/intent/tweet";
  } catch {
    return false;
  }
}

export const openCommand = (url: string): string[] => onHostBin(["open", url]);

export async function openOnMac(url: string): Promise<void> {
  const [cmd, ...args] = openCommand(url);
  await run(cmd, args, { timeout: 15000 });
}
