import { z } from "zod";
import { readSource, writeSource } from "@/lib/server/proposal-source";
import { editProposal, listProposals, proposalsView } from "@/lib/server/proposals";
import { json } from "@/lib/server/respond";
import { route, write } from "@/lib/server/route";

export const dynamic = "force-dynamic";

const saveSchema = z.object({ id: z.string().trim().min(1).max(100), text: z.string() });

export const GET = route((req) => {
  const source = new URL(req.url).searchParams.get("path") || "";
  return new Response(readSource(source), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Security-Policy": "sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

export const PUT = write(
  async ({ id, text }) => {
    const held = (await listProposals()).find((one) => one.id === id);
    if (!held) return json({ why: `no proposal with the id ${id}` }, 404);
    const next = await editProposal(id, { ...held, source: writeSource(id, text) });
    return next ? json(await proposalsView(next)) : json({ why: `no proposal with the id ${id}` }, 404);
  },
  { body: saveSchema, phone: true },
);
