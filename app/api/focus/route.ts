import { changeFocus, clearFocus, readFocus } from "@/lib/server/focus";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = route(async () => readFocus());

export const POST = route(
  async (req: Request) => {
    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return json({ why: "the body is a JSON object with kind and product" }, 400);
    }
    const changed = await changeFocus(raw);
    if (!changed.ok) return json({ why: changed.why }, 400);
    return json(changed.focus);
  },
  { phone: true },
);

export const DELETE = route(async () => json(clearFocus()), { phone: true });
