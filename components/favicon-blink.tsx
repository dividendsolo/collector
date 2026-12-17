"use client";

import { useEffect } from "react";
import { faviconSvg, GLOW_GAP_MS, GLOW_MS } from "@/lib/favicon-blink";

const HEAT = [0, 0.35, 0.7, 1, 1, 0.8, 0.55, 0.3, 0.12, 0];

export function FaviconBlink() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) return;
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const stale = [...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')];
    for (const s of stale) s.remove();
    const link = document.createElement("link");
    link.rel = "icon";
    link.type = "image/svg+xml";
    document.head.appendChild(link);
    const paint = (heat: number) => {
      link.href = `data:image/svg+xml,${encodeURIComponent(faviconSvg(heat, dark.matches))}`;
    };
    paint(0);
    let frames: ReturnType<typeof setTimeout>[] = [];
    const pulse = () => {
      for (const f of frames) clearTimeout(f);
      frames = HEAT.map((heat, i) => setTimeout(() => paint(heat), i * GLOW_MS));
    };
    pulse();
    const timer = setInterval(pulse, GLOW_GAP_MS);
    const repaint = () => paint(0);
    dark.addEventListener("change", repaint);
    return () => {
      clearInterval(timer);
      for (const f of frames) clearTimeout(f);
      dark.removeEventListener("change", repaint);
      link.remove();
      for (const s of stale) document.head.appendChild(s);
    };
  }, []);
  return null;
}
