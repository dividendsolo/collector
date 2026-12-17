import { analytics, pickWindow } from "@/lib/server/analytics";
import { guard } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";
export const GET = async (req: Request) =>
  guard(req) ?? json(await analytics(pickWindow(new URL(req.url).searchParams.get("days"))));
