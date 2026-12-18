import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EYES, eyeColor, eyeScale, faviconSvg, GLOW_GAP_MS, GLOW_MS } from "@/lib/favicon-blink";

describe("the tab icon's eyes swell and warm to amber (the owner, 2026-12-09)", () => {
  it("draws four eyes, two big inside and two small outside", () => {
    expect(EYES).toHaveLength(4);
    const big = EYES.filter((e) => e.rx > 40);
    const small = EYES.filter((e) => e.rx <= 40);
    expect(big).toHaveLength(2);
    expect(small).toHaveLength(2);
    const inner = Math.min(...big.map((e) => Math.abs(e.cx - 256)));
    const outer = Math.min(...small.map((e) => Math.abs(e.cx - 256)));
    expect(inner).toBeLessThan(outer);
  });

  it("grows every eye at the peak and leaves it where it sits", () => {
    expect(eyeScale(0)).toBe(1);
    expect(eyeScale(1)).toBeGreaterThan(1.15);
    const hot = faviconSvg(1, true);
    for (const e of EYES) {
      expect(hot).toContain(`cx="${e.cx}"`);
      expect(hot).toContain(`rx="${(e.rx * eyeScale(1)).toFixed(2)}"`);
    }
  });

  it("warms from pale to amber, and never past it", () => {
    expect(eyeColor(0, true)).toBe("#f7e9ad");
    expect(eyeColor(1, true)).toBe("#ffba2e");
    expect(eyeColor(0, false)).toBe("#e8d48a");
    expect(eyeColor(1, false)).toBe("#d68a14");
  });

  it("uses the light head on a dark tab bar and the dark head on a light one", () => {
    expect(faviconSvg(0, true)).toContain("#f2f4f7");
    expect(faviconSvg(0, false)).toContain("#16181c");
  });

  it("pulses often enough to notice and slowly enough to read", () => {
    expect(GLOW_MS).toBeGreaterThanOrEqual(100);
    expect(GLOW_GAP_MS).toBeGreaterThanOrEqual(2000);
  });

  it("holds the eyes still for a reader who asked for less motion", () => {
    const src = readFileSync("components/favicon-blink.tsx", "utf8");
    expect(src).toContain("prefers-reduced-motion: reduce");
    expect(src).toMatch(/if \(reduced\.matches\) return;/);
  });
});

describe("the glowing icon replaces the static ones (the owner, 2026-12-09)", () => {
  it("takes out every icon link the page shipped, so the browser cannot keep a still one", () => {
    const src = readFileSync("components/favicon-blink.tsx", "utf8");
    expect(src).toContain('link[rel~="icon"]');
    expect(src).toMatch(/for \(const s of stale\) s\.remove\(\);/);
  });
});
