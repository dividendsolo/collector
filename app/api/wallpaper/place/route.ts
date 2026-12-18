import { route } from "@/lib/server/route";
import { readWindowPlaces } from "@/lib/server/window-place";

export const dynamic = "force-dynamic";
export const GET = route(async () => {
  const places = await readWindowPlaces().catch(() => null);
  return Response.json(places ?? { screens: [], windows: [] });
});
