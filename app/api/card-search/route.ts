import { cardStoreFailure, searchStoreCards } from "@/lib/server/card-store";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => {
  const q = (new URL(req.url).searchParams.get("q") || "").trim();
  if (!q) return json({ why: "Type a word to search the cards for." }, 400);
  try {
    return json({ cards: await searchStoreCards(q) });
  } catch (error) {
    const failure = cardStoreFailure(error);
    return json({ why: failure.why }, failure.code);
  }
});
