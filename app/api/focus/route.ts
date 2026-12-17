import { changeFocus, clearFocus, readFocus } from "@/lib/server/focus";
import { guard, refusePhone } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

export const GET = async (req: Request) => guard(req) ?? json(readFocus());

export async function POST(req: Request) {
  const refusal = guard(req) ?? refusePhone(req);
  if (refusal) return refusal;
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ why: "the body is a JSON object with kind and product" }, 400);
  }
  const changed = await changeFocus(raw);
  if (!changed.ok) return json({ why: changed.why }, 400);
  return json(changed.focus);
}

export async function DELETE(req: Request) {
  const refusal = guard(req) ?? refusePhone(req);
  if (refusal) return refusal;
  return json(clearFocus());
}
