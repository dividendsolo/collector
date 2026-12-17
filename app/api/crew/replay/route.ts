import { replay } from "@/lib/server/crew-replay";
import { guard } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const refusal = guard(req);
  if (refusal) return refusal;
  const day = new URL(req.url).searchParams.get("day") || "";
  const read = await replay(day);
  if (!read) return json({ why: "a day is a date, YYYY-MM-DD" }, 400);
  return json(read);
}
