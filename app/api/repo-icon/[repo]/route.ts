import { readFile } from "node:fs/promises";
import path from "node:path";
import { CODE_DIR, emojiSvg, repoIconEmoji, repoIconFile, TYPES } from "@/lib/server/repo-icon";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const GET = route(async (_req: Request, { params }: { params: Promise<{ repo: string }> }) => {
  const repo = (await params).repo;
  const emoji = repoIconEmoji(repo);
  if (emoji) return new Response(emojiSvg(emoji), { headers: { "Content-Type": "image/svg+xml" } });
  const file = repoIconFile(CODE_DIR, repo);
  if (!file) return new Response(null, { status: 404 });
  const bytes = await readFile(file).catch(() => null);
  if (!bytes) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" },
  });
});
