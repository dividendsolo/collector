import { describe, expect, it } from "vitest";
import { warnings } from "@/lib/server/warnings";

const base = { github: {}, cfg: {}, services: [], domains: [], ticketsError: null, x: null, ai: [] } as any;

describe("a machine's root disk over 85% is a Priority task", () => {
  const rows = warnings({
    ...base,
    machines: [
      { name: "ezio", disk: { used_percent: 86 } },
      { name: "altair", disk: { used_percent: 80 } },
    ],
  });
  const diskRows = rows.filter((r: any) => /disk/.test(r.text));

  it("gives one row for the machine over 85%", () => {
    expect(diskRows).toHaveLength(1);
    expect(diskRows[0]).toMatchObject({ group: "cant-work", level: "warn" });
    expect(diskRows[0].text).toContain("ezio");
    expect(diskRows[0].text).toContain("86%");
  });

  it("gives no row for a machine at or under 85%", () => {
    expect(diskRows.some((r: any) => r.text.includes("altair"))).toBe(false);
    const at85 = warnings({ ...base, machines: [{ name: "altair", disk: { used_percent: 85 } }] });
    expect(at85.filter((r: any) => /disk/.test(r.text))).toHaveLength(0);
  });
});
