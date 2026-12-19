export const OWNER_FALLBACK = "owner";

export const ownerSetting = (): string | undefined =>
  process.env.COLLECTOR_OWNER ?? process.env.NEXT_PUBLIC_COLLECTOR_OWNER;

export const ownerKey = (value?: string | null): string => {
  const name = (value ?? "").trim().toLowerCase();
  return name || OWNER_FALLBACK;
};

export const ownerName = (value?: string | null, whenUnset = "You"): string => {
  const name = (value ?? "").trim();
  if (!name) return whenUnset;
  return name[0].toUpperCase() + name.slice(1);
};
