import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";
import { runs } from "@/lib/server/runs";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => {
  const profile = new URL(req.url).searchParams.get("profile") || "";
  if (profile && !/^[\w.-]+$/.test(profile)) return new Response("Bad request", { status: 400 });
  return json(await runs(profile));
});
