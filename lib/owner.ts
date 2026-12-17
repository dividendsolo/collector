export const OWNER_FALLBACK = "owner";

export const ownerKey = (value?: string | null): string => {
  const name = (value ?? "").trim().toLowerCase();
  return name || OWNER_FALLBACK;
};

export const ownerName = (value?: string | null, whenUnset = "You"): string => {
  const name = (value ?? "").trim();
  if (!name) return whenUnset;
  return name[0].toUpperCase() + name.slice(1);
};
