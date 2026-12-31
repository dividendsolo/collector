"use client";

import { useEffect, useState } from "react";
import { applyTheme, KEY, nextTheme, type Theme, themeIcon, themeLabel, themeName, themeOf } from "@/lib/theme";
import { Icon } from "./ui";

const prefersDark = () => typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    setTheme(themeOf(localStorage.getItem(KEY)));
  }, []);

  useEffect(() => {
    if (theme !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => applyTheme("system", document.documentElement, localStorage, media.matches);
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [theme]);

  const pick = () => {
    const to = nextTheme(theme);
    setTheme(to);
    applyTheme(to, document.documentElement, localStorage, prefersDark());
  };

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={pick}
      aria-label={themeLabel(theme)}
      title={themeLabel(theme)}
    >
      <Icon name={themeIcon(theme) as "sun" | "moon" | "monitor"} />
      <span className="label app-label">{themeName(theme)}</span>
    </button>
  );
}
