import { boardStats } from "@/lib/server/board";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const GET = route(() => boardStats());
