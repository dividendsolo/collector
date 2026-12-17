import { guard } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";
import { weekStats } from "@/lib/server/week";

export const dynamic = "force-dynamic";

export const GET = async (req: Request) => guard(req) ?? json(await weekStats());
