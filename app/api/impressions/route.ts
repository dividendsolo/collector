import { guard } from "@/lib/server/guard";
import { impressions } from "@/lib/server/impressions";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";
export const GET = async (req: Request) => guard(req) ?? json({ weeks: await impressions() });
