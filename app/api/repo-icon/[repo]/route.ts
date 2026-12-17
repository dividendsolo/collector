import { readFile } from "node:fs/promises";
import path from "node:path";
import { guard } from "@/lib/server/guard";
import { CODE_DIR, emojiSvg, repoIconEmoji, repoIconFile, TYPES } from "@/lib/server/repo-icon";

const NO_CACHE = { "Cache-Control": "no-cache" };

export const dynamic = "force-dynamic";
export async function GET(req: Request, { params }: { params: Promise<{ repo: string }> }) {
  const refusal = guard(req);
  if (refusal) return refusal;
  const repo = (await params).repo;
  const emoji = repoIconEmoji(repo);
  if (emoji) return new Response(emojiSvg(emoji), { headers: { ...NO_CACHE, "Content-Type": "image/svg+xml" } });
  const file = repoIconFile(CODE_DIR, repo);
  if (!file) return new Response(null, { status: 404, headers: NO_CACHE });
  const bytes = await readFile(file).catch(() => null);
  if (!bytes) return new Response(null, { status: 404, headers: NO_CACHE });
  return new Response(new Uint8Array(bytes), {
    headers: { ...NO_CACHE, "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" },
  });
}
