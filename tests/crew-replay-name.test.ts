import { describe, expect, it } from "vitest";
import { parseRunName, runFromFile } from "@/lib/crew-replay";

const utc = (day: string, clock: string) => Math.floor(new Date(`${day}T${clock}Z`).getTime() / 1000);

describe("the foreman run log name (collector#511)", () => {
  it("reads the role, the repo, the card and the wall clock from the dated form", () => {
    expect(parseRunName("build-abide-115-20261201-015653.log")).toEqual({
      role: "build",
      repo: "abide",
      card: 115,
      wall: utc("2026-12-01", "01:56:53"),
    });
    expect(parseRunName("review-beacon-7-20261204-183010.log")).toEqual({
      role: "review",
      repo: "beacon",
      card: 7,
      wall: utc("2026-12-04", "18:30:10"),
    });
  });

  it("keeps the older undated form, which carries no date and so no wall clock", () => {
    expect(parseRunName("build-abide-10-204044.log")).toEqual({
      role: "build",
      repo: "abide",
      card: 10,
      wall: null,
    });
  });

  it("skips a name it cannot read, and a dated name whose clock is not a date", () => {
    expect(parseRunName("foreman.log")).toBeNull();
    expect(parseRunName("build-abide-115.log")).toBeNull();
    expect(parseRunName("notes.txt")).toBeNull();
    expect(parseRunName("build-abide-115-20261301-015653.log")).toBeNull();
    expect(parseRunName("build-abide-115-20260231-015653.log")).toBeNull();
  });

  it("turns the name's own wall clock into the instant on that machine, from its UTC offset", () => {
    const ended = utc("2026-12-03", "12:00:00");
    expect(runFromFile("build-collector-511-20261203-090000.log", ended, -5 * 3600)).toEqual({
      role: "build",
      repo: "collector",
      card: 511,
      start: utc("2026-12-03", "14:00:00"),
      ended,
    });
    expect(runFromFile("build-collector-511-20261203-090000.log", ended, 0)?.start).toBe(utc("2026-12-03", "09:00:00"));
    expect(runFromFile("build-collector-511-204044.log", ended, -5 * 3600)?.start).toBeNull();
  });
});
