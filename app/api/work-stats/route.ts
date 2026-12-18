import { route } from "@/lib/server/route";
import { workStats } from "@/lib/server/workstats";

export const dynamic = "force-dynamic";
export const GET = route(async () => workStats());
