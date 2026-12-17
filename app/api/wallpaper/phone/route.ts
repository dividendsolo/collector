import { guard } from "@/lib/server/guard";
import { phoneWallpaper } from "@/lib/server/wallpaper";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const refusal = guard(req);
  if (refusal) return refusal;
  const wallpaper = await phoneWallpaper().catch(() => null);
  if (!wallpaper) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(wallpaper.bytes), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" },
  });
}
