import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { timingException } from "./timing-exception";

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collector-gh-")));
const bin = path.join(dir, "bin");
fs.mkdirSync(bin);
const log = path.join(dir, "gh.log");
const configPath = path.join(dir, "config.json");
const envBefore = {
  PATH: process.env.PATH,
  COLLECTOR_GH_BIN: process.env.COLLECTOR_GH_BIN,
  COLLECTOR_CONFIG: process.env.COLLECTOR_CONFIG,
};
process.env.PATH = `${bin}${path.delimiter}${process.env.PATH ?? ""}`;
process.env.COLLECTOR_GH_BIN = bin;
process.env.COLLECTOR_CONFIG = configPath;

let writes = 0;
const answer = (github: "yes" | "no") => {
  writes += 1;
  fs.writeFileSync(configPath, JSON.stringify({ github }));
  const at = new Date(Date.now() + writes * 1000);
  fs.utimesSync(configPath, at, at);
};

const fakeGh = (body: string) => {
  fs.writeFileSync(path.join(bin, "gh"), `#!/bin/sh\nprintf '%s\\n' "$*" >> ${log}\n${body}\n`, { mode: 0o755 });
};

const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "");

const { ghApi, ghCli, ghGraphql } = await import("@/lib/server/gh");

beforeEach(() => {
  answer("yes");
  fs.rmSync(log, { force: true });
});

afterAll(() => {
  if (envBefore.PATH === undefined) delete process.env.PATH;
  else process.env.PATH = envBefore.PATH;
  if (envBefore.COLLECTOR_GH_BIN === undefined) delete process.env.COLLECTOR_GH_BIN;
  else process.env.COLLECTOR_GH_BIN = envBefore.COLLECTOR_GH_BIN;
  if (envBefore.COLLECTOR_CONFIG === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore.COLLECTOR_CONFIG;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("one gh module speaks to gh (collector#33)", () => {
  it("gives ok with the parsed value on a 0 exit with JSON", async () => {
    fakeGh(`printf '%s\\n' '{"login":"octo-user"}'`);
    const r = await ghApi<{ login: string }>("user", { timeout: 5 });
    expect(r.ok).toBe(true);
    expect(r.kind).toBe("ok");
    if (r.ok) expect(r.data).toEqual({ login: "octo-user" });
    expect(calls()).toContain("api user");
  });

  it("parses a GraphQL reply and a CLI JSON reply through the same result", async () => {
    fakeGh(`printf '%s\\n' '{"data":{"viewer":{"login":"octo-user"}}}'`);
    const g = await ghGraphql<{ data: { viewer: { login: string } } }>("{viewer{login}}", { timeout: 5 });
    expect(g.ok && g.data.data.viewer.login).toBe("octo-user");
    expect(calls()).toContain("api graphql -f query={viewer{login}}");
    expect(calls()).not.toContain("query=query=");
    fakeGh(`printf '%s\\n' '{"title":"One card"}'`);
    const c = await ghCli<{ title: string }>(["issue", "view", "7", "--json", "title"], { json: true, timeout: 5 });
    expect(c.ok && c.data.title).toBe("One card");
  });

  it("tells a primary rate limit from a real error", async () => {
    fakeGh(`printf '%s\\n' 'GraphQL: API rate limit exceeded for user ID 1.' >&2\nexit 1`);
    const r = await ghApi<{ login: string }>("user", { timeout: 5 });
    expect(r.ok).toBe(false);
    expect(r.kind).toBe("rate-limited");
  });

  it("reads a secondary rate limit as the minute limit", async () => {
    fakeGh(`printf '%s\\n' 'HTTP 403: You have exceeded a secondary rate limit.' >&2\nexit 1`);
    const r = await ghGraphql<{ data: unknown }>("{viewer{login}}", { timeout: 5 });
    expect(r.ok).toBe(false);
    expect(r.kind).toBe("rate-limited");
    if (!r.ok) expect(r.limit).toBe("minute");
  });

  it("sends every caller's GraphQL text to gh as one query field, never query=query= (collector#33)", async () => {
    fakeGh(`printf '%s\\n' '{"data":{}}'`);
    const { CAL } = await import("@/lib/server/workstats");
    await ghGraphql<{ data: unknown }>(CAL, { timeout: 5 });
    expect(calls()).toContain("api graphql -f query={viewer{contributionsCollection");
    expect(calls()).not.toContain("query=query=");
  });

  it("gives off and starts no process when the install answered no to GitHub", async () => {
    answer("no");
    fakeGh(`printf '%s\\n' '{"login":"should-not-run"}'`);
    const r = await ghApi<{ login: string }>("user", { timeout: 5 });
    expect(r.kind).toBe("off");
    expect(calls()).toBe("");
  });

  it("gives error with the stderr on a non-zero exit", async () => {
    fakeGh(`printf '%s\\n' 'HTTP 500: an unexpected error' >&2\nexit 1`);
    const r = await ghApi<{ login: string }>("user", { timeout: 5, attempts: 1 });
    expect(r.kind).toBe("error");
    if (!r.ok) expect(r.error).toContain("HTTP 500");
  });

  it("gives error when gh times out", async () => {
    fakeGh("sleep 5");
    const r = await ghCli(["auth", "token"], {
      timeout: timingException(0.2, "time limit", "a gh that hangs has to reach the limit"),
      attempts: 1,
    });
    expect(r.kind).toBe("error");
    if (!r.ok) expect(r.error).toContain("timed out");
  });
});
