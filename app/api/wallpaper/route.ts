import { route } from "@/lib/server/route";
import { readWallpaper } from "@/lib/server/wallpaper";

export const dynamic = "force-dynamic";
export const GET = route(async () => {
  const wallpaper = await readWallpaper().catch(() => null);
  if (!wallpaper) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(wallpaper.bytes), { headers: { "Content-Type": wallpaper.type } });
});
