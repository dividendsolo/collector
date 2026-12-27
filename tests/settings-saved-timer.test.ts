import fs from "node:fs";
import { describe, expect, it } from "vitest";

const src = fs.readFileSync("components/settings.tsx", "utf8");

describe("the Saved status timer (collector#120)", () => {
  it("cancels the previous save timer before starting a new one", () => {
    expect(src).toMatch(/clearTimeout\(savedTimer\.current\);\s*savedTimer\.current = setTimeout\(/);
  });

  it("keeps the timer in a ref and clears it on unmount", () => {
    expect(src).toMatch(/const savedTimer = useRef<ReturnType<typeof setTimeout> \| undefined>\(undefined\);/);
    expect(src).toMatch(/useEffect\(\(\) => \(\) => clearTimeout\(savedTimer\.current\), \[\]\);/);
  });
});
