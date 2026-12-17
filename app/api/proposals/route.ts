import type { z } from "zod";
import { addProposalSchema, editProposalSchema } from "@/lib/proposal-schema";
import { guard, refusePhone } from "@/lib/server/guard";
import { leadsWhy } from "@/lib/server/leads";
import {
  addProposal,
  deleteProposal,
  editProposal,
  proposalRefusal,
  proposalsRead,
  proposalsView,
} from "@/lib/server/proposals";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

const issue = (e: z.ZodError) => {
  const [first] = e.issues;
  return first ? `${first.path.join(".") || "proposal"}: ${first.message}` : "bad request";
};

async function body(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

export const GET = async (req: Request) => {
  const refused = guard(req);
  if (refused) return refused;
  const read = await proposalsRead();
  const why = leadsWhy();
  return json(why && !read.why ? { ...read, why } : read);
};

export async function POST(req: Request) {
  const refused = guard(req) ?? refusePhone(req);
  if (refused) return refused;
  const parsed = addProposalSchema.safeParse(await body(req));
  if (!parsed.success) return json({ why: issue(parsed.error) }, 400);
  try {
    return json(proposalsView(await addProposal(parsed.data)));
  } catch (e) {
    return proposalRefusal(e);
  }
}

export async function PUT(req: Request) {
  const refused = guard(req) ?? refusePhone(req);
  if (refused) return refused;
  const parsed = editProposalSchema.safeParse(await body(req));
  if (!parsed.success) return json({ why: issue(parsed.error) }, 400);
  const { id, ...input } = parsed.data;
  try {
    const next = await editProposal(id, input);
    return next ? json(proposalsView(next)) : json({ why: `no proposal with the id ${id}` }, 404);
  } catch (e) {
    return proposalRefusal(e);
  }
}

export async function DELETE(req: Request) {
  const refused = guard(req) ?? refusePhone(req);
  if (refused) return refused;
  const id = new URL(req.url).searchParams.get("id") || "";
  try {
    const next = await deleteProposal(id);
    return next ? json(proposalsView(next)) : json({ why: `no proposal with the id ${id}` }, 404);
  } catch (e) {
    return proposalRefusal(e);
  }
}
