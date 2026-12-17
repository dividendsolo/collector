import { guard, refusePhone } from "@/lib/server/guard";
import { sendProposalRequest } from "@/lib/server/proposal-send";

export const dynamic = "force-dynamic";

export const POST = async (req: Request) => {
  const refused = guard(req) ?? refusePhone(req);
  if (refused) return refused;
  return sendProposalRequest(req);
};
