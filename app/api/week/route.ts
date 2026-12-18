import { route } from "@/lib/server/route";
import { weekStats } from "@/lib/server/week";

export const dynamic = "force-dynamic";
export const GET = route(async () => weekStats());
