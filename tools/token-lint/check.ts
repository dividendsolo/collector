#!/usr/bin/env bun
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { componentsIn, ESCAPE, findElements } from "./elements";
import { findRaw, type Raw } from "./find";
import { keyOf, readTokens, suggest, type Tokens } from "./tokens";

export type Offence = { path: string; line: number; value: string; fix: string };

export type Config = { scope: string[]; tokens: string; rule: string; components: string[] };

const SITUATION: Config = {
  scope: ["web/src"],
  tokens: "web/src/app/globals.css",
  rule: 'web/AGENTS.md "Skin"',
  components: [],
};

function folders(path: string, key: string, value: unknown, empty = false): string[] {
  const list = typeof value === "string" ? [value] : value;
  if (!Array.isArray(list) || (!empty && !list.length) || !list.every((folder) => typeof folder === "string" && folder)) {
    throw new Error(`${path}: ${key} must be a folder or a list of folders`);
  }
  return list;
}

export function readConfig(dir: string): Config {
  const path = join(dir, "config.json");
  if (!existsSync(path)) return SITUATION;
  const given = JSON.parse(readFileSync(path, "utf8"));
  const unknown = Object.keys(given).filter((key) => !(key in SITUATION));
  if (unknown.length) throw new Error(`${path}: unknown key ${unknown.join(", ")}; known: ${Object.keys(SITUATION).join(", ")}`);
  return {
    ...SITUATION,
    ...given,
    scope: "scope" in given ? folders(path, "scope", given.scope) : SITUATION.scope,
    components: "components" in given ? folders(path, "components", given.components, true) : SITUATION.components,
  };
}

const git = (root: string, args: string[]) =>
  execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const inScope = (config: Config) => (path: string) =>
  config.scope.some((folder) => path.startsWith(`${folder}/`)) && /\.(css|tsx)$/.test(path) && path !== config.tokens;

export function addedLines(diff: string): Map<string, Set<number>> {
  const added = new Map<string, Set<number>>();
  let current: Set<number> | null = null;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) {
      const path = line.slice(4);
      current = path === "/dev/null" ? null : new Set();
      if (current) added.set(path.replace(/^b\//, ""), current);
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk && current) {
      const start = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      for (let n = start; n < start + count; n++) current.add(n);
    }
  }
  return added;
}

function renamedFrom(root: string, base: string, scope: string[]): Map<string, string> {
  const status = git(root, ["diff", "--name-status", "-M", "--diff-filter=AMR", "--merge-base", base, "--", ...scope]);
  const from = new Map<string, string>();
  for (const line of status.split("\n").filter(Boolean)) {
    const [kind, first, second] = line.split("\t");
    if (kind.startsWith("R")) from.set(second, first);
    else if (kind === "M") from.set(first, first);
  }
  return from;
}

type Finder = { tokens: Tokens; components: Map<string, string> };

const finder = (root: string, config: Config): Finder => ({
  tokens: readTokens(root, config.tokens),
  components: componentsIn(root, config.components),
});

const rawIn = (find: Finder, path: string, source: string): Raw[] =>
  [...findRaw(path, source), ...findElements(path, source, find.components)].sort((a, b) => a.line - b.line);

function fixFor(raw: Raw, find: Finder): string {
  if (raw.kind !== "element") return suggest(raw, find.tokens);
  const component = find.components.get(raw.value.slice(1, -1));
  return `use the component in ${component}, or add ${ESCAPE} to the element when the raw one is deliberate`;
}

function added(base: Raw[], head: Raw[], lines: Set<number>): Raw[] {
  const before = new Map<string, number>();
  for (const raw of base) before.set(keyOf(raw), (before.get(keyOf(raw)) ?? 0) + 1);
  const groups = new Map<string, Raw[]>();
  for (const raw of head) groups.set(keyOf(raw), [...(groups.get(keyOf(raw)) ?? []), raw]);
  return [...groups].flatMap(([key, raws]) => {
    const extra = raws.length - (before.get(key) ?? 0);
    if (extra <= 0) return [];
    const onAddedLines = raws.filter((raw) => lines.has(raw.line));
    return onAddedLines.length ? onAddedLines : raws.slice(-extra);
  });
}

export function checkDiff(root: string, base: string, config = SITUATION): Offence[] {
  const find = finder(root, config);
  const mergeBase = git(root, ["merge-base", base, "HEAD"]).trim();
  const from = renamedFrom(root, base, config.scope);
  const diff = git(root, ["diff", "--unified=0", "--no-color", "-M", "--diff-filter=AMR", "--merge-base", base, "--", ...config.scope]);
  return [...addedLines(diff)]
    .filter(([path]) => inScope(config)(path) && existsSync(join(root, path)))
    .flatMap(([path, lines]) => {
      const head = rawIn(find, path, readFileSync(join(root, path), "utf8"));
      const old = from.get(path);
      const base = old ? rawIn(find, old, git(root, ["show", `${mergeBase}:${old}`])) : [];
      return added(base, head, lines).map((raw) => ({ path, line: raw.line, value: raw.value, fix: fixFor(raw, find) }));
    })
    .sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
}

export function checkAll(root: string, paths: string[], config = SITUATION): Offence[] {
  const find = finder(root, config);
  const files = git(root, ["ls-files", "--", ...paths]).split("\n").filter(inScope(config));
  return files
    .filter((path) => existsSync(join(root, path)))
    .flatMap((path) =>
      rawIn(find, path, readFileSync(join(root, path), "utf8")).map((raw) => ({
        path,
        line: raw.line,
        value: raw.value,
        fix: fixFor(raw, find),
      })),
    );
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      root: { type: "string", default: "." },
      diff: { type: "string" },
      all: { type: "string", multiple: true },
    },
  });
  const root = values.root;
  const config = readConfig(import.meta.dir);
  const offences = [
    ...(values.diff ? checkDiff(root, values.diff, config) : []),
    ...(values.all?.length ? checkAll(root, values.all, config) : []),
  ];
  if (offences.length) {
    console.error(
      `Raw design values (${config.rule}): use the theme's tokens from ${config.tokens}. Found ${offences.length}:`,
    );
    for (const o of offences) console.error(`  ${o.path}:${o.line}  ${o.value}  ${o.fix}`);
    process.exit(1);
  }
  console.log("token-lint: clean.");
}
