import { z } from "zod";
import { isXReply, openOnMac } from "@/lib/server/open-url";
import { json } from "@/lib/server/respond";
import { write } from "@/lib/server/route";

export const dynamic = "force-dynamic";

const replyWrite = z.object({ url: z.unknown().optional() });

export const POST = write(
  async (body) => {
    const input = body;
    if (!isXReply(input.url)) return json({ why: "only an x.com/intent/tweet reply link opens here" }, 400);
    await openOnMac(input.url);
    return json({ ok: true });
  },
  { body: replyWrite, phone: true },
);
