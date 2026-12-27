import { describe, expect, it } from "vitest";
import { type CrewMachine, crewRows, type WorkingCrewRow } from "@/lib/crew";
import { PROVIDER_ICONS, providerIcon, providerSlug } from "@/lib/providers";

const session = (over: Record<string, unknown> = {}) => ({
  repo: null,
  kind: "session",
  card: null,
  seconds: 4347,
  type: "agent",
  name: "Pi",
  model: "claude-opus-5",
  provider: "Claude subscription",
  tmux: true,
  ...over,
});

const machine = (over: Record<string, unknown> = {}) => ({
  name: "workmac",
  local: true,
  crew: { slots: [{ slot: "build-1", role: "build", state: "free" }] },
  jobs: [{ name: "foreman", profile: "default", schedule_raw: "every 5m" }],
  running: [],
  ...over,
});

describe("the provider a session reports becomes a logo", () => {
  it("maps the display name the daemon sends to a slug", () => {
    expect(providerSlug("Claude subscription")).toBe("anthropic");
    expect(providerSlug("claude-code")).toBe("anthropic");
  });

  it("keeps the slug of any provider that already sends one, so no provider is special-cased", () => {
    expect(providerSlug("nous")).toBe("nous");
    expect(providerSlug("kimi-coding")).toBe("kimi-coding");
    expect(providerSlug("minimax")).toBe("minimax");
  });

  it("has a logo for every provider the app names", () => {
    for (const slug of ["anthropic", "nous", "kimi-coding", "minimax", "xai-oauth"])
      expect(PROVIDER_ICONS[slug], `no logo for ${slug}`).toBeTruthy();
  });

  it("falls back to a neutral mark for a provider nobody has drawn yet", () => {
    expect(providerIcon("a-provider-we-never-heard-of")).toBe("bot");
    expect(providerIcon(null)).toBe("bot");
    expect(providerIcon("")).toBe("bot");
  });

  it("gives a known provider its own logo", () => {
    expect(providerIcon("Claude subscription")).toBe(PROVIDER_ICONS.anthropic);
    expect(providerIcon("nous")).toBe(PROVIDER_ICONS.nous);
  });
});

describe("a local session is a Crew row", () => {
  it("makes one row per running session", () => {
    const rows = crewRows([
      machine({ running: [session(), session({ name: "Codex" })] }),
    ] as unknown as CrewMachine[]) as WorkingCrewRow[];
    expect(rows.filter((r) => r.session)).toHaveLength(2);
  });

  it("sits at the very bottom, under every other row", () => {
    const rows = crewRows([machine({ running: [session()] })] as unknown as CrewMachine[]) as WorkingCrewRow[];
    expect(rows.at(-1)?.session).toBe(true);
    expect(rows.filter((r) => r.session)).toHaveLength(1);
    expect(rows.length).toBeGreaterThan(1);
  });

  it("stays at the bottom even when every other row is idle or free", () => {
    const quiet = machine({
      crew: { slots: [{ slot: "build-1", role: "build", state: "free" }], paused: true },
      running: [session()],
    });
    expect((crewRows([quiet] as unknown as CrewMachine[]) as WorkingCrewRow[]).at(-1)?.session).toBe(true);
  });

  it("carries the terminal mark, not a builder or reviewer mark", () => {
    const row = (crewRows([machine({ running: [session()] })] as unknown as CrewMachine[]) as WorkingCrewRow[]).at(-1);
    expect(row?.icon).toBe("term");
  });

  it("carries the session's provider logo and its model, for the hover box", () => {
    const row = (crewRows([machine({ running: [session()] })] as unknown as CrewMachine[]) as WorkingCrewRow[]).at(-1);
    expect(row?.providerIcon).toBe(PROVIDER_ICONS.anthropic);
    expect(row?.model).toBe("claude-opus-5");
    expect(row?.provider).toBe("Claude subscription");
  });

  it("says interactive for its running time, never tmux", () => {
    const row = crewRows([machine({ running: [session({ tmux: true })] })] as unknown as CrewMachine[]).at(-1);
    expect(row?.now).toContain("interactive");
    expect(row?.now).not.toContain("tmux");
  });

  it("says interactive for a session outside tmux too", () => {
    const row = crewRows([machine({ running: [session({ tmux: false })] })] as unknown as CrewMachine[]).at(-1);
    expect(row?.now).toContain("interactive");
  });

  it("names the session, so two sessions are told apart", () => {
    const rows = crewRows([
      machine({ running: [session({ name: "Pi" }), session({ name: "Codex" })] }),
    ] as unknown as CrewMachine[]) as WorkingCrewRow[];
    const names = rows.filter((r) => r.session).map((r) => r.now);
    expect(names.some((n) => n.includes("Pi"))).toBe(true);
    expect(names.some((n) => n.includes("Codex"))).toBe(true);
  });

  it("leaves a build or script run out: only interactive sessions move here", () => {
    const builder = { kind: "build", type: "agent", name: "pointy-builder", seconds: 300, repo: "pointy", card: 128 };
    expect(
      crewRows([machine({ running: [builder] })] as unknown as CrewMachine[]).filter(
        (r) => (r as WorkingCrewRow).session,
      ),
    ).toHaveLength(0);
  });

  it("adds no session row on a machine that reports none", () => {
    expect(crewRows([machine()] as unknown as CrewMachine[]).filter((r) => (r as WorkingCrewRow).session)).toHaveLength(
      0,
    );
  });
});
