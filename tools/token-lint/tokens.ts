import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ESCAPE_VALUE, type Raw } from "./find";

export type Tokens = { file: string; theme: Map<string, string>; all: Map<string, string> };

const CUSTOM_PROPERTY = /(--[\w-]+)\s*:\s*([^;{}]+);/g;

function customProperties(css: string) {
  const found = new Map<string, string>();
  for (const match of css.matchAll(CUSTOM_PROPERTY)) found.set(match[1], match[2].replace(/\s+/g, " ").trim());
  return found;
}

export function parseTokens(css: string, file: string): Tokens {
  const theme = /@theme\s*\{([^}]*)\}/.exec(css);
  return { file, theme: customProperties(theme?.[1] ?? ""), all: customProperties(css) };
}

export function readTokens(root: string, file: string): Tokens {
  const path = join(root, file);
  return parseTokens(existsSync(path) ? readFileSync(path, "utf8") : "", file);
}

const hex = (value: string) => {
  const lower = value.toLowerCase().replace(/\s+/g, "");
  if (!/^#[0-9a-f]{3,4}$/.test(lower)) return lower;
  return `#${[...lower.slice(1)].map((digit) => digit + digit).join("")}`;
};

function channels(value: string): { rgb: string; alpha: number } | null {
  const full = hex(value);
  const digits = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(full);
  if (digits) {
    const rgb = [0, 2, 4].map((at) => Number.parseInt(digits[1].slice(at, at + 2), 16)).join(",");
    return { rgb, alpha: digits[2] ? Number.parseInt(digits[2], 16) / 255 : 1 };
  }
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i.exec(value.trim());
  if (!fn) return null;
  const alpha = fn[4] === undefined ? 1 : Number(fn[4]) / (fn[5] ? 100 : 1);
  return { rgb: [fn[1], fn[2], fn[3]].map(Number).join(","), alpha };
}

function families(value: string, all: Map<string, string>, depth = 0): string[] {
  return value.split(",").flatMap((part) => {
    const name = /^\s*var\((--[\w-]+)\)\s*$/.exec(part)?.[1];
    const resolved = name && depth < 5 ? all.get(name) : undefined;
    if (resolved) return families(resolved, all, depth + 1);
    return [part.trim().replace(/^["']|["']$/g, "").toLowerCase()];
  });
}

export function keyOf(raw: Raw): string {
  if (raw.kind === "color") return `color ${hex(raw.value)}`;
  if (raw.kind === "element") return `element ${raw.value}`;
  if (raw.kind === "value") return `value ${raw.value}`;
  return `font ${families(raw.value, new Map()).join(",")}`;
}

const elsewhere = (what: string, file: string) =>
  `no ${what} token holds this value: use one from the @theme in ${file}, or add one there and use var(--its-name)`;

export function suggest(raw: Raw, tokens: Tokens): string {
  const theme = [...tokens.theme];
  if (raw.kind === "value") {
    const prefix = /^([\w-]+)-\[/.exec(raw.value)?.[1] ?? "";
    return `no scale step holds this value: use a Tailwind scale class, or a token like ${prefix}-[var(--its-name)], or add ${ESCAPE_VALUE} to the element when the one-off is deliberate`;
  }
  if (raw.kind === "color") {
    const wanted = channels(raw.value);
    const match = theme.find(
      ([name, value]) =>
        name.startsWith("--color-") && (wanted ? channels(value)?.rgb === wanted.rgb : hex(value) === hex(raw.value)),
    );
    if (!match) return elsewhere("color", tokens.file);
    const utility = match[0].slice("--color-".length);
    const alpha = wanted ? Math.round(wanted.alpha * 100) : 100;
    if (alpha < 100) {
      return `use color-mix(in srgb, var(${match[0]}) ${alpha}%, transparent), or a Tailwind class like bg-${utility}/${alpha}`;
    }
    return `use var(${match[0]}), or a Tailwind class like bg-${utility} or text-${utility}`;
  }
  const first = families(raw.value, tokens.all)[0];
  const ranked = theme
    .filter(([name]) => name.startsWith("--font-"))
    .map(([name, value]) => ({ name, index: families(value, tokens.all).indexOf(first) }))
    .filter(({ index }) => index >= 0);
  const best = Math.min(...ranked.map(({ index }) => index));
  const names = ranked.filter(({ index }) => index === best).map(({ name }) => name);
  if (!names.length) return elsewhere("font", tokens.file);
  return `use ${names.map((name) => `var(${name})`).join(" or ")}, or a Tailwind class like ${names
    .map((name) => `font-${name.slice("--font-".length)}`)
    .join(" or ")}`;
}
