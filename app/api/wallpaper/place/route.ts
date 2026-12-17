import { guard } from "@/lib/server/guard";
import { readWindowPlaces } from "@/lib/server/window-place";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const refusal = guard(req);
  if (refusal) return refusal;
  const places = await readWindowPlaces().catch(() => null);
  return Response.json(places ?? { screens: [], windows: [] }, { headers: { "Cache-Control": "no-store" } });
}
