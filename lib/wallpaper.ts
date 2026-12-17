type Size = { width: number; height: number };
type Point = { x: number; y: number };

export type WallpaperBox = Size & Point;

export function wallpaperBox({ screen, image, window }: { screen: Size; image: Size; window: Point }): WallpaperBox {
  const scale = Math.max(screen.width / image.width, screen.height / image.height);
  const width = Math.round(image.width * scale);
  const height = Math.round(image.height * scale);
  return {
    width,
    height,
    x: Math.round((screen.width - width) / 2 - window.x),
    y: Math.round((screen.height - height) / 2 - window.y),
  };
}

export type Rect = Point & Size;
export type AppWindow = Rect & { app: string };

const BROWSERS = new Set(["Brave Browser", "Google Chrome", "Safari", "Arc", "Firefox", "Chromium", "Microsoft Edge"]);
const MAX_TOOLBAR = 240;
const SIDE_SLACK = 2;

const holds = (s: Rect, x: number, y: number) => x >= s.x && x < s.x + s.width && y >= s.y && y < s.y + s.height;

export function pagePlace({
  screens,
  windows,
  inner,
}: {
  screens: Rect[];
  windows: AppWindow[];
  inner: Size;
}): PagePlace | null {
  const win = windows.find(
    (w) =>
      BROWSERS.has(w.app) &&
      Math.abs(w.width - inner.width) <= SIDE_SLACK &&
      w.height - inner.height >= 0 &&
      w.height - inner.height <= MAX_TOOLBAR,
  );
  if (!win) return null;
  const screen = screens.find((s) => holds(s, win.x + win.width / 2, win.y + win.height / 2));
  if (!screen) return null;
  return {
    screen: { width: screen.width, height: screen.height },
    window: { x: win.x - screen.x + (win.width - inner.width), y: win.y - screen.y + (win.height - inner.height) },
  };
}

export type PagePlace = { screen: Size; window: Point };

export const keepPlace = (last: PagePlace | null, now: PagePlace | null): PagePlace | null => now ?? last;

export const wallpaperUrl = (version: string) => `/api/wallpaper?v=${encodeURIComponent(version)}`;
