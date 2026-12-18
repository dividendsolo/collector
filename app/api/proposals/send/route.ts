import { sendProposalRequest } from "@/lib/server/proposal-send";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const POST = route(async (req: Request) => sendProposalRequest(req), { phone: true });
