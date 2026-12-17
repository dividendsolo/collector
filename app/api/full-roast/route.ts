import { config } from "@/lib/server/config";
import { readFullRoasts, siteOf } from "@/lib/server/full-roast";
import { guard } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const refusal = guard(req);
  if (refusal) return refusal;
  const url = new URL(req.url).searchParams.get("url") || "";
  const site = siteOf(config(), url);
  if (!site) return json({ why: "a full teardown is kept for the services in config.json only" }, 400);
  const stored = readFullRoasts()[site.url];
  if (!stored) return json({ why: `no full teardown of ${site.name} yet` }, 404);
  return json({ name: site.name, url: site.url, at: stored.at, text: stored.text });
}
