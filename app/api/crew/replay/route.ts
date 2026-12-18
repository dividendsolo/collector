import { replay } from "@/lib/server/crew-replay";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => {
  const day = new URL(req.url).searchParams.get("day") || "";
  const read = await replay(day);
  if (!read) return json({ why: "a day is a date, YYYY-MM-DD" }, 400);
  return json(read);
});
