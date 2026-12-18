import { route } from "@/lib/server/route";
import { youtube } from "@/lib/server/youtube";

export const dynamic = "force-dynamic";
export const GET = route(async () => youtube());
