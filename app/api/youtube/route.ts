import { guard } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";
import { youtube } from "@/lib/server/youtube";

export const dynamic = "force-dynamic";
export const GET = async (req: Request) => guard(req) ?? json(await youtube());
