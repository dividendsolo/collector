import { z } from "zod";
import { markJobFixed } from "@/lib/server/fixed-jobs";
import { snapshot } from "@/lib/server/machines";
import { json } from "@/lib/server/respond";
import { write } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const POST = write(
  async (body) => {
    const marked = markJobFixed((await snapshot.get()).machines, body);
    return json(marked, marked.ok ? 200 : 409);
  },
  { body: z.object({ machine: z.string(), id: z.string(), run: z.string() }), phone: true },
);
