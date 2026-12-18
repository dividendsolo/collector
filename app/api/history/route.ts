import { history, isHistoryKind } from "@/lib/server/history";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => {
  const kind = new URL(req.url).searchParams.get("kind");
  if (!isHistoryKind(kind)) return json({ error: "unknown history kind" }, 404);
  return json(await history(kind));
});
