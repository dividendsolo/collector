import { impressions } from "@/lib/server/impressions";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const GET = route(async () => ({ weeks: await impressions() }));
