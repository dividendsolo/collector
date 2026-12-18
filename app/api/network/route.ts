import { network } from "@/lib/server/network";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const GET = route(async () => network());
