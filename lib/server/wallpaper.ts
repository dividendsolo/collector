import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";

const run = promisify(execFile);
const IMAGE = /\.(jpe?g|png|heic|webp)$/i;
const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  heic: "image/heic",
  webp: "image/webp",
};

export function parseWallpaperPath(output: string): string | null {
  const first = output.split(",")[0]?.trim() ?? "";
  return first.startsWith("/") && IMAGE.test(first) ? first : null;
}

export const wallpaperVersion = (file: string, changedMs: number) => `${file}@${changedMs}`;

export const THEME_WALLPAPER = path.join(homedir(), ".local", "state", "omarchy", "background");

export interface WallpaperSource {
  stateFile?: string;
  ask?: () => Promise<string>;
}

async function askSystemEvents(): Promise<string> {
  try {
    const { stdout } = await run(
      "osascript",
      ["-e", 'tell application "System Events" to get picture of every desktop'],
      { timeout: 3000 },
    );
    return stdout;
  } catch {
    return "";
  }
}

async function themePicture(stateFile: string): Promise<string | null> {
  const written = parseWallpaperPath(await readFile(stateFile, "utf8").catch(() => ""));
  if (!written) return null;
  return (await stat(written).catch(() => null))?.isFile() ? written : null;
}

export async function wallpaperFile(options: WallpaperSource = {}): Promise<string | null> {
  const written = await themePicture(options.stateFile ?? THEME_WALLPAPER);
  if (written) return written;
  return parseWallpaperPath(await (options.ask ?? askSystemEvents)());
}

export async function currentWallpaperVersion(options: WallpaperSource = {}): Promise<string | null> {
  const file = await wallpaperFile(options);
  if (!file) return null;
  return wallpaperVersion(file, (await stat(file)).mtimeMs);
}

export async function readWallpaper(options: WallpaperSource = {}): Promise<{ bytes: Buffer; type: string } | null> {
  const file = await wallpaperFile(options);
  if (!file) return null;
  const ext = file.split(".").pop()?.toLowerCase() ?? "";
  return { bytes: await readFile(file), type: TYPES[ext] ?? "application/octet-stream" };
}

export const PHONE = { width: 1344, height: 2992 };

export interface Crop {
  scaledWidth: number;
  scaledHeight: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

export function coverCrop(width: number, height: number, toWidth: number, toHeight: number): Crop {
  const scale = Math.max(toWidth / width, toHeight / height);
  const scaledWidth = Math.round(width * scale);
  const scaledHeight = Math.round(height * scale);
  return {
    scaledWidth,
    scaledHeight,
    left: Math.round((scaledWidth - toWidth) / 2),
    top: Math.round((scaledHeight - toHeight) / 2),
    width: toWidth,
    height: toHeight,
  };
}

export interface PhoneOptions extends WallpaperSource {
  size?: { width: number; height: number };
}

export async function phoneWallpaper(options: PhoneOptions = {}): Promise<{ bytes: Buffer; type: string } | null> {
  const file = await wallpaperFile(options);
  if (!file) return null;
  const size = options.size ?? PHONE;
  const { width, height } = await sharp(file).metadata();
  if (!width || !height) return null;
  const crop = coverCrop(width, height, size.width, size.height);
  const bytes = await sharp(file)
    .resize(crop.scaledWidth, crop.scaledHeight, { fit: "fill" })
    .extract({ left: crop.left, top: crop.top, width: crop.width, height: crop.height })
    .jpeg({ quality: 90 })
    .toBuffer();
  return { bytes, type: "image/jpeg" };
}
