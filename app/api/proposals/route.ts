import { addProposalSchema, editProposalSchema } from "@/lib/proposal-schema";
import { leadsWhy } from "@/lib/server/leads";
import { addProposal, deleteProposal, editProposal, proposalsRead, proposalsView } from "@/lib/server/proposals";
import { json } from "@/lib/server/respond";
import { route, write } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const read = await proposalsRead();
  const why = leadsWhy();
  return why && !read.why ? { ...read, why } : read;
});

export const POST = write(async (input) => json(await proposalsView(await addProposal(input))), {
  body: addProposalSchema,
  phone: true,
});

export const PUT = write(
  async ({ id, ...input }) => {
    const next = await editProposal(id, input);
    return next ? json(await proposalsView(next)) : json({ why: `no proposal with the id ${id}` }, 404);
  },
  { body: editProposalSchema, phone: true },
);

export const DELETE = route(
  async (req: Request) => {
    const id = new URL(req.url).searchParams.get("id") || "";
    const next = await deleteProposal(id);
    return next ? json(await proposalsView(next)) : json({ why: `no proposal with the id ${id}` }, 404);
  },
  { phone: true },
);
