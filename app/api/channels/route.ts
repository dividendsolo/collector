import { pickWindow } from "@/lib/server/analytics";
import { channels } from "@/lib/server/channels";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const GET = route(async (req) => channels(pickWindow(new URL(req.url).searchParams.get("days"))));
