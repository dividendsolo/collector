import { type BriefMarks, cleanBriefMarks } from "../briefs";
import { cardStore, NO_CARD_STORE, storeKey } from "./card-store";
import { bearer, fetchWithTimeout, getJson, HttpError, why } from "./http";

export const BRIEFS_TIMEOUT_S = 10;

export class BriefsStoreError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = "BriefsStoreError";
  }
}

interface StoreAccess {
  url: string;
  key: string;
}

export interface BriefsSnapshot {
  marks: BriefMarks;
  imported: boolean;
}

const access = (): StoreAccess => {
  const store = cardStore();
  if (!store) throw new BriefsStoreError(NO_CARD_STORE, 501);
  try {
    return { url: `${store.url}/v1/briefs`, key: storeKey(store) };
  } catch (e) {
    throw new BriefsStoreError((e as Error).message, 503);
  }
};

const snapshotOf = (answer: unknown): BriefsSnapshot => {
  const given = answer as { marks?: unknown; imported?: unknown } | null;
  if (!given || typeof given !== "object" || !given.marks || typeof given.marks !== "object")
    throw new BriefsStoreError("the card store answered no brief marks", 502);
  return { marks: cleanBriefMarks(given.marks), imported: given.imported !== false };
};

const marksOf = (answer: unknown): BriefMarks => snapshotOf(answer).marks;

const refused = (e: unknown): BriefsStoreError => {
  if (e instanceof BriefsStoreError) return e;
  if (e instanceof HttpError)
    return new BriefsStoreError(
      e.code === 401 ? "the card store refused the key (401)" : `the card store answered ${e.code}`,
      e.code,
    );
  return new BriefsStoreError(`the card store did not answer: ${why(e)}`, 502);
};

async function post(at: StoreAccess, url: string, body: unknown): Promise<unknown> {
  let answer: Response;
  try {
    answer = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: { ...bearer(at.key), "content-type": "application/json" },
        body: JSON.stringify(body),
      },
      BRIEFS_TIMEOUT_S,
    );
  } catch (e) {
    throw new BriefsStoreError(`the card store did not answer: ${why(e)}`, 502);
  }
  const given = (await answer.json().catch(() => null)) as { error?: string } | null;
  if (!answer.ok)
    throw new BriefsStoreError(
      given?.error || `the card store refused the change (HTTP ${answer.status})`,
      answer.status,
    );
  return given;
}

export async function briefsSnapshot(): Promise<BriefsSnapshot> {
  const at = access();
  try {
    return snapshotOf(await getJson<unknown>(at.url, bearer(at.key), BRIEFS_TIMEOUT_S));
  } catch (e) {
    throw refused(e);
  }
}

export async function setBriefMark(key: string, change: { read?: boolean; archived?: boolean }): Promise<BriefMarks> {
  const at = access();
  try {
    return marksOf(await post(at, at.url, { key, ...change }));
  } catch (e) {
    throw refused(e);
  }
}

export async function setBriefItemMark(key: string, item: number, done: boolean): Promise<BriefMarks> {
  const at = access();
  try {
    return marksOf(await post(at, `${at.url}/done`, { key, item, done }));
  } catch (e) {
    throw refused(e);
  }
}

export async function importBriefMarks(marks: BriefMarks): Promise<BriefsSnapshot> {
  const at = access();
  try {
    return snapshotOf(await post(at, `${at.url}/import`, { marks }));
  } catch (e) {
    throw refused(e);
  }
}
