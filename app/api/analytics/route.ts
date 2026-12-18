import { analytics, pickWindow } from "@/lib/server/analytics";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const GET = route(async (req) => analytics(pickWindow(new URL(req.url).searchParams.get("days"))));
