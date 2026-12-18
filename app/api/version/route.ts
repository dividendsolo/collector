import { route } from "@/lib/server/route";
import { servedSide } from "@/lib/update";

export const dynamic = "force-dynamic";
export const GET = route(() => new Response(servedSide().id ?? "dev", { headers: { "Content-Type": "text/plain" } }));
