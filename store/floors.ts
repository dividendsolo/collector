import { eq } from "drizzle-orm";
import type { Refusal } from "./cards";
import type { Store } from "./db";
import { repoFloors } from "./schema";

export interface Floor {
  repo: string;
  floor: number;
}

export const readFloor = (db: Pick<Store, "select">, repo: string): number | null => {
  const row = db.select({ floor: repoFloors.floor }).from(repoFloors).where(eq(repoFloors.repo, repo)).get();
  return row ? row.floor : null;
};

export const raiseFloor = (db: Store, repo: string, floor: number): Floor | Refusal => {
  const held = readFloor(db, repo);
  if (held !== null && floor < held)
    return { error: `the floor for ${repo} is ${held}, and a floor only goes up`, code: 400 };
  db.insert(repoFloors).values({ repo, floor }).onConflictDoUpdate({ target: repoFloors.repo, set: { floor } }).run();
  return { repo, floor };
};
