import { guard, refusePhone } from "@/lib/server/guard";
import { isXReply, openOnMac } from "@/lib/server/open-url";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const refusal = guard(req) ?? refusePhone(req);
  if (refusal) return refusal;
  const input = (await req.json().catch(() => ({}))) as { url?: unknown };
  if (!isXReply(input.url)) return json({ why: "only an x.com/intent/tweet reply link opens here" }, 400);
  await openOnMac(input.url);
  return json({ ok: true });
}
