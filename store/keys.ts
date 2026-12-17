import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const KEYS_ENV = "CARD_STORE_KEYS";

const keysSchema = z
  .record(z.string().min(1), z.string().min(16, "a key is at least 16 characters"))
  .refine((keys) => Object.keys(keys).length > 0, "at least one machine and key");

export type Keys = Record<string, string>;

const SHAPE = 'it maps each machine to its key, as {"laptop":"<key>","server":"<key>"}';

export const parseKeys = (raw: string | undefined | null): Keys => {
  if (!raw) {
    throw new Error(`${KEYS_ENV} is not set; ${SHAPE}`);
  }
  let given: unknown;
  try {
    given = JSON.parse(raw);
  } catch {
    throw new Error(`${KEYS_ENV} is not JSON; ${SHAPE}`);
  }
  const parsed = keysSchema.safeParse(given);
  if (!parsed.success) {
    throw new Error(`${KEYS_ENV}: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`);
  }
  return parsed.data;
};

export const bearer = (header: string | null): string | null => {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? "");
  return match ? match[1] : null;
};

const digest = (value: string) => createHash("sha256").update(value).digest();

export const authenticate = (keys: Keys, presented: string | null): string | null => {
  if (!presented) return null;
  const wanted = digest(presented);
  let machine: string | null = null;
  for (const [name, key] of Object.entries(keys)) {
    if (timingSafeEqual(wanted, digest(key))) machine = name;
  }
  return machine;
};
