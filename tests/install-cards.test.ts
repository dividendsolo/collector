import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CARD_STORE_URL, frameWorld, read, storeOn } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks where the cards live (collector#12)", () => {
  it("with --cards local: saves a store on this Mac, its key in .env, and starts the store from the folder", async () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"]);
    expect(w.code).toBe(0);
    expect(w.cfg().cards).toBe("local");
    expect(w.cfg().store).toEqual({ url: expect.stringMatching(CARD_STORE_URL), key: "CARD_STORE_KEY" });
    expect(w.cfg().board).toBeUndefined();
    const key = /^CARD_STORE_KEY=(\S+)$/m.exec(w.env())?.[1] ?? "";
    expect(key).toHaveLength(48);
    expect(w.env()).toContain(`CARD_STORE_KEYS={"this-mac":"${key}"}`);
    expect(w.env()).toContain(`CARD_STORE_DB=${path.join(path.dirname(w.config), "cards.db")}`);
    await vi.waitFor(() => expect(w.bun).toContain("store/server.ts"), { timeout: 2_000, interval: 10 });
    expect(w.stdout).toContain("[x] Cards live: a card store on this Mac");
    expect(w.stdout).not.toContain(key);
  });

  it("writes the store's key to a .env only this account can read", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"]);
    expect(w.code).toBe(0);
    expect(fs.statSync(w.envPath).mode & 0o777).toBe(0o600);
  });

  it("with --cards local and start-at-login yes: the login job starts the store, and the install starts no second copy", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "yes", "--github", "no", "--cards", "local"]);
    expect(w.code).toBe(0);
    expect(w.launchctl).toContain("com.example.collector-store.plist");
    expect(w.bun).toContain("--store");
    expect(w.bun).not.toContain("store/server.ts");
  });

  it("with --cards github: saves GitHub issues as the source, no store, and starts no store", () => {
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "yes", "--cards", "github"],
      "",
      undefined,
      {
        gh: "signed-in",
        login: "octo-user",
      },
    );
    expect(w.code).toBe(0);
    expect(w.cfg().cards).toBe("github");
    expect(w.cfg().store).toBeUndefined();
    expect(w.cfg().board.lanes["needs-triage"]).toBeNull();
    expect(w.cfg().board.label_repos).toEqual(["octo-user/one", "octo-user/two"]);
    expect(w.gh).toContain("repo list octo-user");
    expect(w.env()).not.toContain("CARD_STORE_KEY");
    expect(w.bun).not.toContain("store/server.ts");
    expect(w.stdout).toContain("[x] Cards live: GitHub issues");
  });

  it("with --cards github and a board that already names its repos: keeps them", () => {
    const existing = JSON.stringify({
      board: { lanes: { "needs-info": null }, priorities: {}, label_repos: ["mine/kept"] },
    });
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "yes", "--cards", "github"],
      "",
      existing,
      { gh: "signed-in", login: "octo-user" },
    );
    expect(w.code).toBe(0);
    expect(w.cfg().board.label_repos).toEqual(["mine/kept"]);
  });

  it("a re-run that moves the cards from the store on this Mac to GitHub: drops the store and writes the first board", () => {
    const existing = JSON.stringify({
      cards: "local",
      store: { url: "http://127.0.0.1:4100", key: "CARD_STORE_KEY" },
    });
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "yes", "--cards", "github"],
      "",
      existing,
      { gh: "signed-in", login: "octo-user" },
    );
    expect(w.code).toBe(0);
    expect(w.cfg().cards).toBe("github");
    expect(w.cfg().store).toBeUndefined();
    expect(w.cfg().board.lanes["needs-triage"]).toBeNull();
    expect(w.cfg().board.label_repos).toEqual(["octo-user/one", "octo-user/two"]);
  });

  it("with --container yes and --cards local: the collector container gets the key the store got", () => {
    const w = frameWorld(["--container", "yes", "--start-at-login", "no", "--github", "no", "--cards", "local"]);
    expect(w.code).toBe(0);
    const key = /^CARD_STORE_KEY=(\S+)$/m.exec(w.env())?.[1] ?? "";
    expect(key).toHaveLength(48);
    expect(w.kiri).toContain(`card_store_key=${key}`);
    expect(w.kiri).toContain(`card_store_keys={"this-mac":"${key}"}`);
    expect(w.cfg().store.url).toBe("http://store:4100");
  });

  it("compose gives the collector container the checkout's own .env and the store's key", () => {
    const compose = read("compose.yaml");
    const collector = compose.split("\n  collector:\n")[1];
    expect(collector).toContain("COLLECTOR_ENV: ${COLLECTOR_ENV:-/run/collector-checkout/.env}");
    expect(collector).toContain("CARD_STORE_KEY: ${CARD_STORE_KEY:-}");
    expect(collector).toContain("- .:/run/collector-checkout:ro");
    expect(compose).not.toContain("code/collector/.env");
  });

  it("answers GitHub issues with a store on this Mac when GitHub is off, and says why", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "github"]);
    expect(w.code).toBe(0);
    expect(w.cfg().cards).toBe("local");
    expect(w.stdout).toContain("Collector is not reading GitHub, so the cards live in a store on this Mac.");
  });

  it("with --cards server: reads the store with its key, then saves the address and the key in .env", async () => {
    const key = "0123456789abcdef0123456789abcdef";
    const store = await storeOn(key);
    const w = frameWorld([
      "--container",
      "no",
      "--start-at-login",
      "no",
      "--github",
      "no",
      "--cards",
      "server",
      "--card-store-url",
      `http://127.0.0.1:${store.port}`,
      "--card-store-key",
      key,
    ]);
    await store.close();
    expect(w.code).toBe(0);
    expect(w.cfg().cards).toBe("server");
    expect(w.cfg().store).toEqual({ url: `http://127.0.0.1:${store.port}`, key: "CARD_STORE_KEY" });
    expect(w.env()).toContain(`CARD_STORE_KEY=${key}`);
    expect(w.env()).not.toContain("CARD_STORE_KEYS");
    expect(w.stdout).toContain(`The card store at http://127.0.0.1:${store.port} answers`);
    expect(w.stdout).toContain(`[x] Cards live: the card store at http://127.0.0.1:${store.port}`);
    expect(w.bun).not.toContain("store/server.ts");
  });

  it("with --cards server and a store that refuses the key: stops, names the store, and saves nothing", async () => {
    const store = await storeOn("another-machines-key-0000");
    const w = frameWorld([
      "--container",
      "no",
      "--start-at-login",
      "no",
      "--cards",
      "server",
      "--card-store-url",
      `http://127.0.0.1:${store.port}`,
      "--card-store-key",
      "0000000000000000not-this-one",
    ]);
    await store.close();
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("refused the key (401)");
    expect(w.cfg()).toBeNull();
  });

  it("with --cards server and no address or key: stops and says what a server store needs, and changes nothing", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--cards", "server"]);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("a card store on a server needs its address");
    expect(w.cfg()).toBeNull();
  });

  it("refuses a --cards value it does not know, with the help, and changes nothing", () => {
    const w = frameWorld(["--container", "no", "--cards", "cloud"]);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.cfg()).toBeNull();
  });
});
