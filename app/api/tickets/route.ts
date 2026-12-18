import { ready, ticketsView } from "@/lib/server/board";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  await ready();
  return ticketsView();
});
