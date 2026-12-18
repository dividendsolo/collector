const WEB_SCHEMES = ["http://", "https://"];
const LINK_SCHEMES = ["http:", "https:", "mailto:"];

export function webUrl(url: unknown): string | undefined {
  const s = typeof url === "string" ? url.trim() : "";
  return WEB_SCHEMES.some((scheme) => s.toLowerCase().startsWith(scheme)) ? s : undefined;
}

export function pageHref(url: unknown): string | undefined {
  const s = typeof url === "string" ? url.trim() : "";
  return s.startsWith("#/") && !/\s/.test(s) ? s : undefined;
}

export const noticeHref = (url: unknown): string | undefined => webUrl(url) ?? pageHref(url);

const DATA_IMAGE = "image/";

export function imageSrc(src: unknown): string | undefined {
  const s = typeof src === "string" ? src.trim() : "";
  if (!s) return undefined;
  try {
    const url = new URL(s);
    if (url.protocol === "https:") return s;
    return url.protocol === "data:" && url.pathname.toLowerCase().startsWith(DATA_IMAGE) ? s : undefined;
  } catch {
    return undefined;
  }
}

export function linkHref(href: string): string | undefined {
  try {
    const url = new URL(href);
    if (!LINK_SCHEMES.includes(url.protocol)) return undefined;
    return url.protocol === "mailto:" && !url.pathname ? undefined : href;
  } catch {
    return undefined;
  }
}
