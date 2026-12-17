import fs from "node:fs";
import path from "node:path";
import type { MessagePatterns } from "../messages";
import { agentStackDirOf, type Config, config } from "./config";
import { expandHome } from "./paths";

export class CommentKindsError extends Error {}

export const kindsPath = (base: NodeJS.ProcessEnv = process.env, cfg: Config = config()): string => {
  if (base.COLLECTOR_COMMENT_KINDS) return base.COLLECTOR_COMMENT_KINDS;
  const dir = agentStackDirOf(cfg);
  return dir ? path.join(expandHome(dir), "vps", "scripts", "comment_kinds.json") : "";
};

export interface AskPatterns {
  marker: RegExp;
  kind: RegExp;
  action: RegExp;
}

const askCache = new Map<string, AskPatterns>();
const messageCache = new Map<string, MessagePatterns | null>();

function kindsOf(file: string): Record<string, any> {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new CommentKindsError(`${file}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const pattern = (raw: unknown): RegExp | null => (typeof raw === "string" ? new RegExp(raw, "m") : null);

export function askPatterns(base: NodeJS.ProcessEnv = process.env, cfg: Config = config()): AskPatterns {
  const file = kindsPath(base, cfg);
  if (!file) throw new CommentKindsError("agent_stack_dir is not set in config.json");
  const hit = askCache.get(file);
  if (hit) return hit;
  const parsed = kindsOf(file);
  const marker = parsed?.ask?.marker;
  const kind = parsed?.ask?.fields?.kind?.pattern;
  const action = parsed?.ask?.fields?.action?.pattern;
  if (typeof marker !== "string" || typeof kind !== "string" || typeof action !== "string")
    throw new CommentKindsError(`${file}: the ask kind needs a marker and kind and action fields`);
  const patterns = {
    marker: new RegExp(marker, "m"),
    kind: new RegExp(kind, "m"),
    action: new RegExp(action, "m"),
  };
  askCache.set(file, patterns);
  return patterns;
}

export function messagePatterns(base: NodeJS.ProcessEnv = process.env, cfg: Config = config()): MessagePatterns | null {
  const file = kindsPath(base, cfg);
  if (!file) return null;
  const hit = messageCache.get(file);
  if (hit !== undefined) return hit;
  const parsed = kindsOf(file);
  const message = parsed?.message;
  const read = parsed?.["message-read"];
  if (!message && !read) {
    messageCache.set(file, null);
    return null;
  }
  const patterns = {
    message: {
      marker: pattern(message?.marker),
      from: pattern(message?.fields?.from?.pattern),
      to: pattern(message?.fields?.to?.pattern),
      replyTo: pattern(message?.fields?.["reply-to"]?.pattern),
    },
    read: {
      marker: pattern(read?.marker),
      by: pattern(read?.fields?.by?.pattern),
      ref: pattern(read?.fields?.ref?.pattern),
    },
  };
  const missing = Object.entries({ ...patterns.message, ...patterns.read }).filter(([, one]) => !one);
  if (missing.length)
    throw new CommentKindsError(
      `${file}: the message and message-read kinds need a marker and their fields, missing ${missing
        .map(([name]) => name)
        .join(", ")}`,
    );
  const found = patterns as MessagePatterns;
  messageCache.set(file, found);
  return found;
}

export function commentKindsError(base: NodeJS.ProcessEnv = process.env, cfg: Config = config()): string | null {
  if (!kindsPath(base, cfg)) return null;
  try {
    askPatterns(base, cfg);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
