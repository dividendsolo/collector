import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const root = process.cwd();
const read = (file: string) => readFileSync(path.join(root, "app", file), "utf8");
const css = [read("theme.css"), PAGE_CSS, read("motion.css")].join("\n");
const libraryOwned = /^--(color|font|radius|xy)-/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return /\.(css|tsx?)$/.test(name) ? [full] : [];
  });
}

describe("custom properties", () => {
  it("reads every property the page declares for itself", () => {
    const code = ["app", "components", "lib"].flatMap((dir) => sources(path.join(root, dir)));
    const text = code.map((file) => readFileSync(file, "utf8")).join("\n");
    const declared = new Set([...css.matchAll(/(?:^|[;{\s])(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
    const unread = [...declared].filter((name) => !libraryOwned.test(name) && !text.includes(`var(${name}`));
    expect(unread).toEqual([]);
  });
});
