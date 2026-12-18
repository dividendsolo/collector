import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { coverCrop, PHONE, phoneWallpaper, readWallpaper } from "@/lib/server/wallpaper";

const PHONE_ADDRESS = "100.64.0.7";
const dirs = vi.hoisted(() => ({ root: "" }));
const phones = vi.hoisted(() => ({ wallpaper: vi.fn() }));

vi.mock("@/lib/server/paths", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const paths = await import("node:path");
  const actual = await vi.importActual<typeof import("@/lib/server/paths")>("@/lib/server/paths");
  const root = fs.mkdtempSync(paths.join(os.tmpdir(), "collector-phone-wallpaper-"));
  dirs.root = root;
  const configPath = paths.join(root, "config.json");
  fs.writeFileSync(configPath, JSON.stringify({ serve_devices: [PHONE_ADDRESS] }));
  return { ...actual, ROOT: root, CONFIG_PATH: configPath };
});

vi.mock("@/lib/server/wallpaper", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/wallpaper")>("@/lib/server/wallpaper");
  phones.wallpaper.mockImplementation(actual.phoneWallpaper);
  return { ...actual, phoneWallpaper: phones.wallpaper };
});

afterAll(() => {
  rmSync(dirs.root, { recursive: true, force: true });
});

const PICTURE = path.join(process.cwd(), "tests", "fixtures", "wallpaper.webp");

const stateFor = (picture: string): string => {
  const dir = mkdtempSync(path.join(tmpdir(), "wallpaper-state-"));
  const state = path.join(dir, "background");
  writeFileSync(state, `${picture}\n`);
  return state;
};

const withNoMacTools = async <T>(run: () => Promise<T>): Promise<T> => {
  const saved = process.env.PATH;
  process.env.PATH = mkdtempSync(path.join(tmpdir(), "no-mac-tools-"));
  try {
    return await run();
  } finally {
    process.env.PATH = saved;
  }
};

describe("the crop that fits a desktop wallpaper on a phone", () => {
  it("fills the phone screen from a wide desktop picture, cropping the sides", () => {
    const got = coverCrop(6688, 3764, PHONE.width, PHONE.height);
    expect(got.height).toBe(PHONE.height);
    expect(got.width).toBe(PHONE.width);
    expect(got.scaledHeight).toBe(PHONE.height);
    expect(got.scaledWidth).toBeGreaterThanOrEqual(PHONE.width);
  });

  it("takes the middle, so the subject of a landscape is kept", () => {
    const got = coverCrop(6688, 3764, 1344, 2992);
    expect(got.left).toBe(Math.round((got.scaledWidth - 1344) / 2));
    expect(got.top).toBe(0);
  });

  it("crops the top and bottom of a picture taller than the phone", () => {
    const got = coverCrop(1000, 4000, 1344, 2992);
    expect(got.scaledWidth).toBe(1344);
    expect(got.scaledHeight).toBeGreaterThanOrEqual(2992);
    expect(got.left).toBe(0);
    expect(got.top).toBeGreaterThan(0);
  });

  it("never scales a picture that is already the phone's shape", () => {
    const got = coverCrop(1344, 2992, 1344, 2992);
    expect(got).toMatchObject({ scaledWidth: 1344, scaledHeight: 2992, left: 0, top: 0 });
  });

  it("is the Pixel 8 Pro screen, portrait", () => {
    expect(PHONE).toEqual({ width: 1344, height: 2992 });
  });
});

describe("the phone copy where the Mac's own tools are not there, the way the container runs (collector#598)", () => {
  it("makes the phone JPEG from the picture the theme switcher wrote, with no sips and no osascript", async () => {
    const got = await withNoMacTools(() => phoneWallpaper({ stateFile: stateFor(PICTURE) }));
    expect(got?.type).toBe("image/jpeg");
    const made = await sharp(got?.bytes).metadata();
    expect(made.format).toBe("jpeg");
    expect(made.width).toBe(PHONE.width);
    expect(made.height).toBe(PHONE.height);
  });

  it("says no picture rather than failing when the theme wrote none and the machine has no osascript", async () => {
    expect(await withNoMacTools(() => phoneWallpaper({ stateFile: stateFor("none") }))).toBeNull();
  });

  it("serves the desktop picture itself, since reading the file needs no tool at all", async () => {
    const got = await withNoMacTools(() => readWallpaper({ stateFile: stateFor(PICTURE) }));
    expect(got?.type).toBe("image/webp");
    expect(got?.bytes).toEqual(readFileSync(PICTURE));
  });
});

describe("the phone wallpaper route", () => {
  const HOST = "127.0.0.1:4000";
  const TAILNET = "workmac.tailnet.ts.net";
  let get: (req: Request) => Promise<Response>;

  beforeAll(async () => {
    get = (await import("@/app/api/wallpaper/phone/route")).GET;
  });

  it("is open to the phone over Tailscale, the same as every other wallpaper route", async () => {
    phones.wallpaper.mockResolvedValueOnce(null);
    const res = await get(
      new Request(`http://${TAILNET}/api/wallpaper/phone`, {
        headers: {
          host: TAILNET,
          "tailscale-user-login": "someone@example.com",
          "x-forwarded-for": PHONE_ADDRESS,
        },
      }),
    );
    expect(res.status).toBe(404);
  });

  it("sends a JPEG, which Automate on Android can read, never the desktop's WebP", async () => {
    phones.wallpaper.mockResolvedValueOnce({ bytes: Buffer.from([1, 2, 3]), type: "image/jpeg" });
    const res = await get(new Request(`http://${HOST}/api/wallpaper/phone`, { headers: { host: HOST } }));
    expect(res.headers.get("content-type")).toBe("image/jpeg");
  });

  it("is never cached, so a changed wallpaper is the one the phone downloads", async () => {
    phones.wallpaper.mockResolvedValueOnce({ bytes: Buffer.from([1, 2, 3]), type: "image/jpeg" });
    const res = await get(new Request(`http://${HOST}/api/wallpaper/phone`, { headers: { host: HOST } }));
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
