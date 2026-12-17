import { guard } from "@/lib/server/guard";
import { readWallpaper } from "@/lib/server/wallpaper";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const refusal = guard(req);
  if (refusal) return refusal;
  const wallpaper = await readWallpaper().catch(() => null);
  if (!wallpaper) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(wallpaper.bytes), {
    headers: { "Content-Type": wallpaper.type, "Cache-Control": "private, max-age=31536000, immutable" },
  });
}
