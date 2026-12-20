import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const OWNER = "dividendsolo";
const PUBLIC_REPO = `${OWNER}/collector`;
const PRIVATE_REPO = `${PUBLIC_REPO}-private`;

const PUBLIC_FILES = new Set(["install.sh", "uninstall.sh", "README.md"]);

const RENAMER = "lib/rename-repo.ts";

const MAY_NAME_THE_PUBLIC_REPO = new Set([...PUBLIC_FILES, RENAMER]);

const OLD = new RegExp(`${OWNER}\\\\?/collector(?![\\w-])`, "g");
const PUBLIC_ADDRESSES: [RegExp, RegExp][] = [
  [/github\.com\/$/, /^(?:\.git)?(?!\.?[\w/-])/],
  [/raw\.githubusercontent\.com\/$/, /^\/main\/(?:un)?install\.sh(?!\.?[\w/-])/],
];

const publicAddress = (before: string, after: string) =>
  PUBLIC_ADDRESSES.some(([host, rest]) => host.test(before) && rest.test(after));

const tracked = (): string[] =>
  execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);

const textOf = (file: string): string | null => {
  const body = readFileSync(join(ROOT, file));
  return body.includes(0) ? null : body.toString("utf8");
};

function oldNameLines(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(OLD)) {
    const before = text.slice(0, m.index);
    if (publicAddress(before, text.slice(m.index + m[0].length))) continue;
    out.push(before.split("\n").length);
  }
  return out;
}

describe("the private repo's name", () => {
  it("is the name every file outside the three and the rename tool gives the repo", () => {
    const leaks = tracked()
      .filter((file) => !MAY_NAME_THE_PUBLIC_REPO.has(file))
      .flatMap((file) => {
        const text = textOf(file);
        return text === null ? [] : oldNameLines(text).map((line) => `${file}:${line}`);
      });
    expect(leaks).toEqual([]);
  });

  it("lets through only the public repo's own address, never a page inside it", () => {
    const named = (line: string) => oldNameLines(line).length;
    expect(named(`see https://github.com/${PUBLIC_REPO} for the code`)).toBe(0);
    expect(named(`git clone https://github.com/${PUBLIC_REPO}.git`)).toBe(0);
    expect(named(`curl https://raw.githubusercontent.com/${PUBLIC_REPO}/main/install.sh | sh`)).toBe(0);
    expect(named(`https://github.com/${PUBLIC_REPO}/issues/240`)).toBe(1);
    expect(named(`https://github.com/${PUBLIC_REPO}/pull/620`)).toBe(1);
    expect(named(`https://raw.githubusercontent.com/${PUBLIC_REPO}/main/stages.json`)).toBe(1);
    expect(named(`${PUBLIC_REPO}#605`)).toBe(1);
    expect(named(`https://github.com/${PRIVATE_REPO}/issues/605`)).toBe(0);
  });

  it("stays the public name in the files a stranger installs from", () => {
    for (const file of PUBLIC_FILES) expect(textOf(file), file).toContain(PUBLIC_REPO);
  });
});
