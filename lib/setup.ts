export const SETTINGS_HASH = "#/settings";

export const setupHref = (id: string): string => `${SETTINGS_HASH}?answer=${encodeURIComponent(id)}`;

const ASKED = /[?&]answer=([^&]*)/;

export const answerAsked = (hash: string): string | null => {
  const raw = hash.match(ASKED)?.[1];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};
