import { describe, expect, it } from "vitest";
import { siteRepos } from "@/lib/server/analytics";
import { badConfigValues } from "@/lib/server/config";

describe("each analytics site names its repo in config.json, never in code", () => {
  const source = {
    url: "https://a.example",
    key: "K",
    sites: ["one.example", "two.example"],
    repos: { "one.example": "acme/one", "Two.Example": "acme/two" },
  };

  it("maps a site to the repo config.json names for it, case-insensitively", () => {
    expect(siteRepos([source])).toEqual({ "one.example": "acme/one", "two.example": "acme/two" });
  });

  it("names no repo for a site config.json gives none, so nothing is guessed", () => {
    expect(siteRepos([{ ...source, repos: undefined }])).toEqual({});
  });

  it("refuses a repo that is not owner/name", () => {
    expect(badConfigValues({ analytics: [{ ...source, repos: { "one.example": "nope" } }] })).toEqual([
      'analytics[0] (https://a.example).repos["one.example"] "nope" is not owner/name',
    ]);
  });
});
