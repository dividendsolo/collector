import { cardStoreFailure, searchStoreCards } from "@/lib/server/card-store";
import { guard } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const refusal = guard(req);
  if (refusal) return refusal;
  const q = (new URL(req.url).searchParams.get("q") || "").trim();
  if (!q) return json({ why: "Type a word to search the cards for." }, 400);
  try {
    return json({ cards: await searchStoreCards(q) });
  } catch (error) {
    const failure = cardStoreFailure(error);
    return json({ why: failure.why }, failure.code);
  }
}
