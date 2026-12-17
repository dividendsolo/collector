import { guard } from "@/lib/server/guard";
import { currentWallpaperVersion } from "@/lib/server/wallpaper";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const refusal = guard(req);
  if (refusal) return refusal;
  const version = await currentWallpaperVersion().catch(() => null);
  return new Response(version ?? "", {
    status: version ? 200 : 404,
    headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" },
  });
}
