import fs from "node:fs";
import { suggestSites } from "../lib/server/site-suggest";

const args = process.argv.slice(2);

const valueAfter = (name: string): string | null => {
  const at = args.indexOf(name);
  return at >= 0 && at + 1 < args.length ? args[at + 1] : null;
};

const tokenIn = (path: string | null, name: string): string | null => {
  if (!path) return null;
  let text = "";
  try {
    text = fs.readFileSync(path, "utf8");
  } catch {
    return null;
  }
  for (const line of text.split("\n")) {
    if (!line.startsWith(`${name}=`)) continue;
    const value = line
      .slice(name.length + 1)
      .trim()
      .replace(/^["']|["']$/g, "")
      .trim();
    if (value) return value;
  }
  return null;
};

const main = async () => {
  const envPath = valueAfter("--env");
  const sites = await suggestSites({
    vercel: args.includes("--vercel") ? tokenIn(envPath, "VERCEL_TOKEN") : null,
    cloudflare: args.includes("--cloudflare") ? tokenIn(envPath, "CLOUDFLARE_REGISTRAR_TOKEN") : null,
  });
  if (sites.length) process.stdout.write(`${sites.join("\n")}\n`);
};

main().catch(() => process.exit(0));
