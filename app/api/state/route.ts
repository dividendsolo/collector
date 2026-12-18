import { route } from "@/lib/server/route";
import { state } from "@/lib/server/state";

export const dynamic = "force-dynamic";
export const GET = route(async () => state());
