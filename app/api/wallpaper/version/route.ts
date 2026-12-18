import { route } from "@/lib/server/route";
import { currentWallpaperVersion } from "@/lib/server/wallpaper";

export const dynamic = "force-dynamic";
export const GET = route(async () => {
  const version = await currentWallpaperVersion().catch(() => null);
  return new Response(version ?? "", {
    status: version ? 200 : 404,
    headers: { "Content-Type": "text/plain" },
  });
});
