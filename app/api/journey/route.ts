import { journey } from "@/lib/server/journey";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams;
  const repo = q.get("repo") || "";
  const n = q.get("n") || "";
  if (!/^[\w.-]+$/.test(repo) || !/^\d+$/.test(n)) return new Response("Bad request", { status: 400 });
  return json(await journey(repo, Number(n)));
});
