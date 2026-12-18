import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.join(process.cwd(), "app");
const panels = readdirSync(path.join(root, "panels"))
  .filter((name) => name.endsWith(".css"))
  .sort()
  .map((name) => path.join(root, "panels", name));

export const PAGE_CSS = [path.join(root, "globals.css"), ...panels]
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");
