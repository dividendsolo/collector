import { sendProposalRequest, sendSchema } from "@/lib/server/proposal-send";
import { write } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const POST = write(async (body) => sendProposalRequest(body), {
  body: sendSchema,
  phone: true,
});
