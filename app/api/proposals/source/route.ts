import { z } from "zod";
import { guard, refusePhone } from "@/lib/server/guard";
import { readSource, writeSource } from "@/lib/server/proposal-source";
import { editProposal, listProposals, proposalRefusal, proposalsView } from "@/lib/server/proposals";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

const saveSchema = z.object({ id: z.string().trim().min(1).max(100), text: z.string() });

async function body(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

export const GET = (req: Request) => {
  const refused = guard(req);
  if (refused) return refused;
  const source = new URL(req.url).searchParams.get("path") || "";
  try {
    return new Response(readSource(source), {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "content-security-policy": "sandbox",
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    return proposalRefusal(e);
  }
};

export async function PUT(req: Request) {
  const refused = guard(req) ?? refusePhone(req);
  if (refused) return refused;
  const parsed = saveSchema.safeParse(await body(req));
  if (!parsed.success) return json({ why: parsed.error.issues[0]?.message ?? "bad request" }, 400);
  const { id, text } = parsed.data;
  try {
    const held = (await listProposals()).find((one) => one.id === id);
    if (!held) return json({ why: `no proposal with the id ${id}` }, 404);
    const next = await editProposal(id, { ...held, source: writeSource(id, text) });
    return next ? json(proposalsView(next)) : json({ why: `no proposal with the id ${id}` }, 404);
  } catch (e) {
    return proposalRefusal(e);
  }
}
