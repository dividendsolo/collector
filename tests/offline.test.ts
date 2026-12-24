import { describe, expect, it } from "vitest";
import { reaches } from "@/lib/server/online";
import { warnings } from "@/lib/server/warnings";
import { storeBar } from "@/lib/toasts";

const base = { github: {}, cfg: {}, services: [], domains: [], ticketsError: null, x: null, ai: [] } as any;

const outage = {
  machines: [{ name: "buildbox", error: "no route to host" }],
  services: [{ name: "Abide", url: "https://abide.example", status: "down", error: "EAI_AGAIN" }],
  ticketsError: "error connecting to api.github.com",
  ai: [{ provider: "nous", out: true, left: "$0.00", windows: [] }],
};

const NOW = Date.parse("2026-12-13T22:08:00Z");

describe("no internet is one line and nothing else (collector#599)", () => {
  it("gives one No internet connection row while the check fails", () => {
    expect(warnings({ ...base, ...outage, online: false })).toEqual([
      { group: "cant-work", level: "error", text: "No internet connection" },
    ]);
  });

  it("keeps every reach row when the internet is there, since a real outage is not ours to hide", () => {
    const texts = warnings({ ...base, ...outage, online: true }).map((w) => w.text);
    expect(texts).toContain("buildbox can't be reached: there was no connection");
    expect(texts).toContain("Abide is down: there was no connection");
    expect(texts.some((t) => t.startsWith("Collector can't read the cards"))).toBe(true);
    expect(texts).not.toContain("No internet connection");
  });

  it("draws no card store bar while the machine reaches nothing", () => {
    const store = { ok: false, host: "buildbox", since: NOW - 600_000 };
    expect(storeBar(store, NOW, false)).toBeNull();
    expect(storeBar(store, NOW, true)?.text).toContain("Card store on buildbox unreachable");
    expect(storeBar(store, NOW)?.text).toContain("Card store on buildbox unreachable");
  });
});

describe("the internet check asks names no vendor owns (collector#599)", () => {
  const no = () => Promise.reject(new Error("EAI_AGAIN"));
  const yes = (name: string) => (name === "one.one.one.one" ? Promise.resolve({ address: "1.1.1.1" }) : no());

  it("answers no when neither name resolves", async () => {
    expect(await reaches(no)).toBe(false);
  });

  it("answers yes when one resolves, even after the other failed", async () => {
    expect(await reaches(yes)).toBe(true);
  });

  it("asks both names, so one resolver hiccup is not read as a broken internet", async () => {
    const asked: string[] = [];
    await reaches((name) => {
      asked.push(name);
      return no();
    });
    expect(asked).toHaveLength(2);
    expect(new Set(asked).size).toBe(2);
  });
});
