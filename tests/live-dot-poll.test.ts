import { afterEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({
  setters: new Map<unknown, ReturnType<typeof vi.fn>>(),
  callbacks: [] as Array<() => Promise<void>>,
}));

vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return {
    ...react,
    useState: (initial: unknown) => {
      const set = vi.fn();
      hooks.setters.set(initial, set);
      return [initial, set];
    },
    useCallback: (fn: () => Promise<void>) => {
      hooks.callbacks.push(fn);
      return fn;
    },
    useEffect: () => {},
  };
});

const { LiveProvider } = await import("@/components/data");

const tickWith = (fetch: () => Promise<unknown>) => {
  hooks.setters.clear();
  hooks.callbacks.length = 0;
  vi.stubGlobal("fetch", fetch);
  LiveProvider({ children: null });
  const setLiveClass = hooks.setters.get("live") as ReturnType<typeof vi.fn>;
  return { tick: hooks.callbacks[0], setLiveClass };
};

describe("the top bar's live dot on the 15-second poll (collector#281)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("stays still while a routine poll is in flight", () => {
    const { tick, setLiveClass } = tickWith(() => new Promise(() => {}));
    tick();
    expect(setLiveClass).not.toHaveBeenCalledWith("live busy");
  });

  it("settles on live when the poll answers", async () => {
    const { tick, setLiveClass } = tickWith(async () => ({ json: async () => ({ at: 1795400000 }) }));
    await tick();
    expect(setLiveClass.mock.calls).toEqual([["live"]]);
  });

  it("turns down when the server does not answer and no restart is under way", async () => {
    vi.stubGlobal("sessionStorage", { getItem: () => null, removeItem: () => {} });
    const { tick, setLiveClass } = tickWith(async () => {
      throw new TypeError("fetch failed");
    });
    await tick();
    expect(setLiveClass.mock.calls).toEqual([["live down"]]);
  });

  it("pulses while the server restarts onto a new build", async () => {
    vi.stubGlobal("sessionStorage", { getItem: () => String(Date.now()), removeItem: () => {} });
    const { tick, setLiveClass } = tickWith(async () => {
      throw new TypeError("fetch failed");
    });
    await tick();
    expect(setLiveClass.mock.calls).toEqual([["live busy"]]);
  });
});
