"use client";

import { useEffect, useRef, useState } from "react";
import {
  type AppWindow,
  keepPlace,
  type PagePlace,
  pagePlace,
  type Rect,
  type WallpaperBox,
  wallpaperBox,
  wallpaperUrl,
} from "@/lib/wallpaper";

const FOLLOW_MS = 250;
const CHECK_MS = 2000;

type Size = { width: number; height: number };
type Loaded = { url: string; size: Size };
type ScreenEdges = Screen & { availLeft?: number; availTop?: number };

function windowOrigin() {
  const edges = window.screen as ScreenEdges;
  return {
    x: window.screenX - (edges.availLeft ?? 0) + (window.outerWidth - window.innerWidth),
    y: window.screenY - (edges.availTop ?? 0) + (window.outerHeight - window.innerHeight),
  };
}

function useWallpaperImage(on: boolean): Loaded | null {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    if (!on) return;
    let seen = "";
    let stopped = false;
    const check = async () => {
      try {
        const res = await fetch("/api/wallpaper/version", { cache: "no-store" });
        const version = res.ok ? await res.text() : "";
        if (!version || version === seen) return;
        seen = version;
        const url = wallpaperUrl(version);
        const img = new Image();
        img.src = url;
        await img.decode();
        if (!stopped && seen === version)
          setLoaded({ url, size: { width: img.naturalWidth, height: img.naturalHeight } });
      } catch {}
    };
    check();
    const timer = setInterval(check, CHECK_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [on]);
  return loaded;
}

const PLACE_MS = 1000;

type Places = { screens: Rect[]; windows: AppWindow[] };

function useWindowPlaces(on: boolean): Places | null {
  const [places, setPlaces] = useState<Places | null>(null);
  useEffect(() => {
    if (!on) return;
    let last = "";
    const read = async () => {
      try {
        const res = await fetch("/api/wallpaper/place", { cache: "no-store" });
        if (!res.ok) return;
        const text = await res.text();
        if (text !== last) {
          last = text;
          setPlaces(JSON.parse(text));
        }
      } catch {}
    };
    read();
    const timer = setInterval(read, PLACE_MS);
    return () => clearInterval(timer);
  }, [on]);
  return places;
}

export function useWallpaper(on: boolean): Record<string, string> | null {
  const image = useWallpaperImage(on);
  const places = useWindowPlaces(Boolean(image));
  const [box, setBox] = useState<WallpaperBox | null>(null);
  const known = useRef<PagePlace | null>(null);
  useEffect(() => {
    if (!image) return;
    let last = "";
    const place = () => {
      known.current = keepPlace(
        known.current,
        places ? pagePlace({ ...places, inner: { width: window.innerWidth, height: window.innerHeight } }) : null,
      );
      const real = known.current;
      const next = wallpaperBox({
        screen: real?.screen ?? { width: window.screen.width, height: window.screen.height },
        image: image.size,
        window: real?.window ?? windowOrigin(),
      });
      const key = `${next.x},${next.y},${next.width},${next.height}`;
      if (key !== last) {
        last = key;
        setBox(next);
      }
    };
    place();
    const timer = setInterval(place, FOLLOW_MS);
    window.addEventListener("resize", place);
    return () => {
      clearInterval(timer);
      window.removeEventListener("resize", place);
    };
  }, [image, places]);
  if (!image || !box) return null;
  return {
    "--wp-url": `url("${image.url}")`,
    "--wp-x": `${box.x}px`,
    "--wp-y": `${box.y}px`,
    "--wp-w": `${box.width}px`,
    "--wp-h": `${box.height}px`,
  };
}
