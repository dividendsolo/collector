import { guard } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";
import { runs } from "@/lib/server/runs";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const refusal = guard(req);
  if (refusal) return refusal;
  const profile = new URL(req.url).searchParams.get("profile") || "";
  if (profile && !/^[\w.-]+$/.test(profile)) return new Response("Bad request", { status: 400 });
  return json(await runs(profile));
}
