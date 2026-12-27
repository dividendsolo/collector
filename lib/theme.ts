export const THEMES = ["light", "dark", "system"] as const;

export type Theme = (typeof THEMES)[number];

export const KEY = "collector.theme";

export const CHROME = { light: "#fafafa", dark: "#131415" } as const;

const LABELS: Record<Theme, string> = {
  system: "Theme: system",
  light: "Theme: light",
  dark: "Theme: dark",
};

const ICONS: Record<Theme, string> = { system: "monitor", light: "sun", dark: "moon" };

const NAMES: Record<Theme, string> = {
  system: "System theme",
  light: "Light theme",
  dark: "Dark theme",
};

export const themeName = (theme: Theme): string => NAMES[theme];

export const themeLabel = (theme: Theme): string => LABELS[theme];

export const themeIcon = (theme: Theme): string => ICONS[theme];

export const nextTheme = (theme: Theme): Theme => THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];

export const themeOf = (value: string | null): Theme => (value === "dark" || value === "system" ? value : "light");

export function applyTheme(
  theme: Theme,
  root: { classList: { add: (c: string) => void; remove: (c: string) => void } },
  store: { setItem: (k: string, v: string) => void },
  prefersDark: boolean,
): void {
  const dark = theme === "dark" || (theme === "system" && prefersDark);
  if (dark) root.classList.add("dark");
  else root.classList.remove("dark");
  if (typeof document !== "undefined")
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute("content", dark ? CHROME.dark : CHROME.light);
    });
  store.setItem(KEY, theme);
}
