import { isBriefFile } from "@/lib/briefs";
import { briefImage } from "@/lib/server/briefs";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

const DATA_IMAGE = /^data:(image\/[A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/;

export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams;
  const machine = q.get("machine") || "";
  const file = q.get("file") || "";
  const index = Number(q.get("n"));
  if (!machine || !isBriefFile(file) || !Number.isInteger(index) || index < 0) {
    return json({ why: "an image is a machine, one .md file name and an index" }, 400);
  }
  const { image, why } = await briefImage(machine, file, index);
  if (!image) return json({ why }, 404);
  const parsed = DATA_IMAGE.exec(image);
  if (!parsed) return json({ why: "that image is not a base64 image" }, 404);
  return new Response(Buffer.from(parsed[2] as string, "base64"), {
    headers: { "Content-Type": parsed[1] as string, "X-Content-Type-Options": "nosniff" },
  });
});
