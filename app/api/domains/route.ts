import { domains } from "@/lib/server/domains";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const GET = route(async () => domains());
