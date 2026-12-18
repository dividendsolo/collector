import { describe, expect, it } from "vitest";
import { isTailnetAddress, tailnetAddress } from "@/lib/server/tailnet";

describe("a tailnet address (collector#233)", () => {
  it("reads the form Serve writes in X-Forwarded-For, at either family", () => {
    expect(tailnetAddress("100.64.0.7")).toBe("100.64.0.7");
    expect(tailnetAddress("fd7a:115c:a1e0::a1b2:c3d4")).toBe("fd7a:115c:a1e0::a1b2:c3d4");
  });

  it("takes the address out of the shapes a proxy can leave around it", () => {
    expect(tailnetAddress(" 100.64.0.7 ")).toBe("100.64.0.7");
    expect(tailnetAddress("100.64.0.7:51234")).toBe("100.64.0.7");
    expect(tailnetAddress("[fd7a:115c:a1e0::1]:443")).toBe("fd7a:115c:a1e0::1");
    expect(tailnetAddress("FD7A:115C:A1E0::1")).toBe("fd7a:115c:a1e0::1");
    expect(tailnetAddress("fd7a:115c:a1e0::1%en0")).toBe("fd7a:115c:a1e0::1");
  });

  it("refuses a name, a loopback address, and an address outside the tailnet ranges", () => {
    for (const other of [
      "",
      "workmac",
      "127.0.0.1",
      "100.63.0.1",
      "100.128.0.1",
      "100.64.0.999",
      "192.0.2.5",
      "fd7a:115b::1",
    ]) {
      expect(tailnetAddress(other), other).toBeNull();
      expect(isTailnetAddress(other), other).toBe(false);
    }
  });
});
