import { route } from "@/lib/server/route";
import { vendors } from "@/lib/server/vendors";

export const dynamic = "force-dynamic";
export const GET = route(async () => vendors());
