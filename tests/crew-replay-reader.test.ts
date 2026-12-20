import path from "node:path";
import { describe, expect, it } from "vitest";
import { ask, folder } from "./ask";

interface Listing {
  present: boolean;
  offset?: number;
  files: { file: string; ended: number }[];
}

const at = (day: string, clock: string) => Math.floor(new Date(`${day}T${clock}`).getTime() / 1000);
const FROM = at("2026-12-03", "00:00:00");
const TO = at("2026-12-04", "00:00:00");

const read = (testCase: {
  from: number;
  to: number;
  files?: Record<string, { mtime?: number }>;
  missing?: boolean;
}) => {
  const dir = folder(testCase.files ?? {});
  return ask("replay", { args: [testCase.from, testCase.to, testCase.missing ? path.join(dir, "not-there") : dir] })
    .value as Listing;
};

describe("collect.py's replay window reader (collector#511)", () => {
  it("returns the run logs whose own end falls in the window, and the three hours after it", () => {
    const listing = read({
      from: FROM,
      to: TO,
      files: {
        "build-collector-511-20261203-090000.log": { mtime: at("2026-12-03", "09:40:00") },
        "review-collector-500-20261203-231000.log": { mtime: at("2026-12-04", "01:30:00") },
        "build-collector-1-20261202-100000.log": { mtime: at("2026-12-02", "10:30:00") },
        "foreman.log": { mtime: at("2026-12-03", "12:00:00") },
        "notes.txt": { mtime: at("2026-12-03", "12:00:00") },
      },
    });
    expect(listing.present).toBe(true);
    expect(typeof listing.offset).toBe("number");
    expect(listing.files.map((file) => file.file)).toEqual([
      "build-collector-511-20261203-090000.log",
      "review-collector-500-20261203-231000.log",
    ]);
    expect(listing.files[0].ended).toBe(at("2026-12-03", "09:40:00"));
  });

  it("says a machine has nothing to replay when it has no foreman folder", () => {
    expect(read({ from: FROM, to: TO, missing: true })).toEqual({ present: false, files: [] });
  });
});
