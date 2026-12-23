import { eq } from "drizzle-orm";
import type { Store } from "./db";
import { storeSettings } from "./schema";

export const MODE_PER_REPO = "per-repo";

export const MODE_ONE_SEQUENCE = "one-sequence";

export type NumberMode = typeof MODE_PER_REPO | typeof MODE_ONE_SEQUENCE;

export const readNumberMode = (db: Pick<Store, "select">): NumberMode => {
  const row = db
    .select({ numbering: storeSettings.numbering })
    .from(storeSettings)
    .where(eq(storeSettings.id, 1))
    .get();
  if (!row) throw new Error("the store has no saved number mode");
  if (row.numbering === MODE_PER_REPO || row.numbering === MODE_ONE_SEQUENCE) return row.numbering;
  throw new Error(`the store's number mode is ${row.numbering}`);
};

export const writeNumberMode = (db: Pick<Store, "update">, numbering: NumberMode, nextNumber?: number): void => {
  const set = nextNumber === undefined ? { numbering } : { numbering, nextNumber };
  db.update(storeSettings).set(set).where(eq(storeSettings.id, 1)).run();
};
