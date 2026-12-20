import { BriefsFileError, BriefsStoreError } from "@/lib/server/briefs";
import { CardStoreError } from "@/lib/server/card-store";
import { ConfigFileError } from "@/lib/server/config";
import { InboxConflict, InboxFileError } from "@/lib/server/inbox";
import { ProposalSendError } from "@/lib/server/proposal-send";
import { ProposalSourceError } from "@/lib/server/proposal-source";
import { ProposalsFileError } from "@/lib/server/proposals-file";
import { ProposalsStoreError } from "@/lib/server/proposals-store";
import { json } from "@/lib/server/respond";
import { SettingsError } from "@/lib/server/settings";

export class Refused extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "Refused";
  }
}

export const refuse = (why: string, status = 400) => new Refused(why, status);

export interface Refusal {
  why: string;
  status: number;
}

const inRange = (status: number | null | undefined) => (status && status >= 400 && status < 600 ? status : 502);

export function refusalOf(error: unknown): Refusal | null {
  if (error instanceof Refused) return { why: error.message, status: error.status };
  if (error instanceof ConfigFileError) return { why: error.message, status: 409 };
  if (error instanceof BriefsFileError) return { why: error.message, status: 409 };
  if (error instanceof BriefsStoreError) return { why: error.message, status: inRange(error.status) };
  if (error instanceof InboxFileError || error instanceof InboxConflict) return { why: error.message, status: 409 };
  if (error instanceof SettingsError) return { why: error.message, status: 400 };
  if (error instanceof CardStoreError) return { why: error.message, status: inRange(error.code) };
  if (error instanceof ProposalSourceError) return { why: error.message, status: inRange(error.code) };
  if (error instanceof ProposalsFileError) return { why: error.message, status: inRange(error.code) };
  if (error instanceof ProposalsStoreError) return { why: error.message, status: error.status === 404 ? 404 : 503 };
  if (error instanceof ProposalSendError) return { why: error.message, status: inRange(error.status) };
  return null;
}

export const refusalResponse = (error: unknown): Response | null => {
  const refusal = refusalOf(error);
  return refusal ? json({ why: refusal.why }, refusal.status) : null;
};
