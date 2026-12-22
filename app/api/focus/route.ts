import { z } from "zod";
import { changeFocus, clearFocus, readFocus } from "@/lib/server/focus";
import { json } from "@/lib/server/respond";
import { route, write } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = route(async () => readFocus());

const focusWrite = z.object({ kind: z.unknown().optional(), product: z.unknown().optional() });

export const POST = write(
  async (body) => {
    const changed = await changeFocus(body);
    if (!changed.ok) return json({ why: changed.why }, 400);
    return json(changed.focus);
  },
  { body: focusWrite, phone: true },
);

export const DELETE = route(async () => json(clearFocus()), { phone: true });
