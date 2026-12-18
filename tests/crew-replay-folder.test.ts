import { describe, expect, it, vi } from "vitest";
import type { Config } from "@/lib/server/config";

const setup = vi.hoisted(() => ({ cfg: {} as Config }));

vi.mock("@/lib/server/run", () => ({
  run: async () => [{ present: false, files: [] }, null],
}));

vi.mock("@/lib/server/config", async (original) => ({
  ...(await original<typeof import("@/lib/server/config")>()),
  config: () => setup.cfg,
}));

describe("the replay names the foreman folder it read (collector-private#589)", () => {
  it("names the configured foreman_dir when that folder is missing", async () => {
    setup.cfg = { foreman_dir: "/srv/orch", machines: [{ name: "buildbox" }] };
    const { replay } = await import("@/lib/server/crew-replay");
    const read = await replay("2026-12-01");
    expect(read?.machines).toEqual([{ name: "buildbox", why: "no /srv/orch folder" }]);
  });

  it("says no foreman_dir is set when the config has none (collector-private#683)", async () => {
    setup.cfg = { machines: [{ name: "buildbox" }] };
    const { replay } = await import("@/lib/server/crew-replay");
    const read = await replay("2026-12-02");
    expect(read?.machines).toEqual([{ name: "buildbox", why: "no foreman_dir set" }]);
  });
});
