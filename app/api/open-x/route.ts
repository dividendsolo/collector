import { isXReply, openOnMac } from "@/lib/server/open-url";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const POST = route(
  async (req: Request) => {
    const input = (await req.json().catch(() => ({}))) as { url?: unknown };
    if (!isXReply(input.url)) return json({ why: "only an x.com/intent/tweet reply link opens here" }, 400);
    await openOnMac(input.url);
    return json({ ok: true });
  },
  { phone: true },
);
