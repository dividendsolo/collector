import { route } from "@/lib/server/route";
import { checkServices } from "@/lib/server/services";

export const dynamic = "force-dynamic";
export const GET = route(async () => checkServices());
