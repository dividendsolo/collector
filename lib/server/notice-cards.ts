import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createStoreCard } from "./card-store";
import { config, repoNames } from "./config";

type Fix = { repo: string; area?: string; type?: string; priority?: string; title?: string };
type NoticeRow = { text: string; fix?: unknown; ack?: { key?: string } };

const CACHE = path.join(os.homedir(), ".collector-private", "notice-cards.json");

const readCache = (): Record<string, string> => {
  try {
    return JSON.parse(fs.readFileSync(CACHE, "utf8"));
  } catch {
    return {};
  }
};

const writeCache = (cache: Record<string, string>) => {
  try {
    fs.mkdirSync(path.dirname(CACHE), { recursive: true });
    fs.writeFileSync(CACHE, JSON.stringify(cache, null, 2));
  } catch {}
};

const fixOf = (row: NoticeRow): Fix | null => {
  const raw = row.fix;
  if (raw && typeof raw === "object" && typeof (raw as Fix).repo === "string") return raw as Fix;
  const key = row.ack?.key || "";
  if (key.startsWith("model-log:")) {
    return {
      repo: "agent-stack",
      area: "agents",
      type: "bug",
      priority: "P2",
      title: "hermes-fallback-patch.py does not match the updated Hermes model-log line",
    };
  }
  return null;
};

export async function fileAgentReadyNotices(rows: NoticeRow[]): Promise<void> {
  const cfg = config();
  if (!cfg.store) return;
  const cache = readCache();
  let changed = false;
  for (const row of rows) {
    const fix = fixOf(row);
    if (!fix) continue;
    const key = row.ack?.key || row.text;
    if (cache[key]) continue;
    const repo = fix.repo.includes("/") ? fix.repo : repoNames(cfg, fix.repo)[0];
    if (!repo) continue;
    try {
      const card = await createStoreCard({
        repo,
        title: fix.title || row.text.slice(0, 70),
        body: `${row.text}\n\nRaised automatically from a machine notice. Fix the cause and close this card.`,
        status: "ready-for-agent",
        priority: fix.priority || "P2",
        type: fix.type || "bug",
        area: fix.area || "agents",
      });
      cache[key] = `${repo}#${card.number}`;
      changed = true;
    } catch {}
  }
  if (changed) writeCache(cache);
}
