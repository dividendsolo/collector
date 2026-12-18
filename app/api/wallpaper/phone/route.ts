import { route } from "@/lib/server/route";
import { phoneWallpaper } from "@/lib/server/wallpaper";

export const dynamic = "force-dynamic";
export const GET = route(async () => {
  const wallpaper = await phoneWallpaper().catch(() => null);
  if (!wallpaper) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(wallpaper.bytes), { headers: { "Content-Type": "image/jpeg" } });
});
