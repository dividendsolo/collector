import { existsSync } from "node:fs";
import path from "node:path";
import { type Config, config, projectEmoji } from "@/lib/server/config";
import { HOME } from "@/lib/server/paths";

export const CODE_DIR = path.join(HOME, "code");

const CANDIDATES = [
  "app/icon.svg",
  "public/icon.svg",
  "web/public/icon.svg",
  "public/favicon.svg",
  "app/icon.png",
  "public/icon.png",
  "web/public/icon.png",
  "app/apple-icon.png",
  "public/icons/icon-192.png",
  "app/favicon.ico",
  "app/icon.ico",
  "public/favicon.ico",
  "src/app/favicon.ico",
  "logo.svg",
  "favicon.png",
  "logo.png",
];

export const repoIconEmoji = (repo: string, cfg: Config = config()): string | null => projectEmoji(cfg, repo) ?? null;

export const emojiSvg = (emoji: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">${emoji}</text></svg>`;

export const TYPES: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

export function repoIconFile(codeDir: string, repo: string): string | null {
  if (!/^[A-Za-z0-9._-]+$/.test(repo) || repo.startsWith(".")) return null;
  for (const candidate of CANDIDATES) {
    const file = path.join(codeDir, repo, candidate);
    if (existsSync(file)) return file;
  }
  return null;
}
