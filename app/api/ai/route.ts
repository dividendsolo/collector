import { ai } from "@/lib/server/ai";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const GET = route(async () => ai.get());
