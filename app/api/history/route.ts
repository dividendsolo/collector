import { guard } from "@/lib/server/guard";
import { history, isHistoryKind } from "@/lib/server/history";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

export const GET = async (req: Request) => {
  const refused = guard(req);
  if (refused) return refused;
  const kind = new URL(req.url).searchParams.get("kind");
  if (!isHistoryKind(kind)) return json({ error: "unknown history kind" }, 404);
  return json(await history(kind));
};
