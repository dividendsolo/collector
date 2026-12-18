import { describe, expect, it } from "vitest";
import { liveSite } from "@/lib/repos";

const SERVICES = [{ name: "web", url: "https://example.com/" }];

describe("a project row's live site", () => {
  it("links Collector's own row to this page's port, under the private name GitHub gives it", () => {
    expect(liveSite({ name: "collector-private", live: "", homepage: "" }, SERVICES, () => "4000")).toEqual({
      url: "http://localhost:4000",
      svc: undefined,
      local: true,
    });
  });

  it("links the public copy's row to this page's port too", () => {
    expect(liveSite({ name: "collector", live: "", homepage: "" }, SERVICES, () => "4100").url).toBe(
      "http://localhost:4100",
    );
  });

  it("keeps a homepage and finds the service that serves it", () => {
    expect(liveSite({ name: "collector-private", homepage: "https://example.com" }, SERVICES, () => "4000")).toEqual({
      url: "https://example.com",
      svc: SERVICES[0],
      local: false,
    });
  });

  it("gives another repo with no site no link", () => {
    expect(liveSite({ name: "collector-tools", live: "", homepage: "" }, SERVICES, () => "4000")).toEqual({
      url: "",
      svc: undefined,
      local: false,
    });
  });

  it("reads the port only for Collector's own row, so a page drawn on the server never asks for it", () => {
    const port = () => {
      throw new Error("no location on the server");
    };
    expect(liveSite({ name: "acme-web", homepage: "https://example.com" }, SERVICES, port).url).toBe(
      "https://example.com",
    );
  });
});
