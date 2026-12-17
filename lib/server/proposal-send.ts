import { z } from "zod";
import { isEmail, mailOf, sentEdit } from "../proposal-email";
import { proposalId } from "../proposal-schema";
import type { Proposal } from "../proposals";
import { secret } from "./env";
import { fetchWithTimeout, why } from "./http";
import { editProposal, listProposals, proposalsView } from "./proposals";
import { json } from "./respond";

export const RESEND_URL = "https://api.resend.com/emails";
export const RESEND_KEY_ENV = "RESEND_API_KEY";
export const FROM_ENV = "PROPOSAL_FROM";
export const REPLY_TO_ENV = "PROPOSAL_REPLY_TO";
export const SEND_TIMEOUT_S = 20;
export const WHY_MAX = 300;

export interface Outgoing {
  to: string[];
  subject: string;
  text: string;
}

export type Mailer = (mail: Outgoing) => Promise<string>;

export class ProposalSendError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
    this.name = "ProposalSendError";
  }
}

const oneLine = (text: unknown): string =>
  String(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, WHY_MAX);

export const resendMailer = (): Mailer => async (mail) => {
  const key = secret(RESEND_KEY_ENV).trim();
  if (!key)
    throw new ProposalSendError(`${RESEND_KEY_ENV} is not set in Collector's env file, so nothing was sent`, 503);
  const reply = secret(REPLY_TO_ENV).trim();
  if (!reply)
    throw new ProposalSendError(
      `${REPLY_TO_ENV} is not set in Collector's env file, so the client's answer has nowhere to go`,
      503,
    );
  const from = secret(FROM_ENV).trim();
  if (!from)
    throw new ProposalSendError(
      `${FROM_ENV} is not set in Collector's env file: it is the address the proposal goes out from`,
      503,
    );
  const body = JSON.stringify({ from, reply_to: reply, to: mail.to, subject: mail.subject, text: mail.text });
  let answer: Response;
  try {
    answer = await fetchWithTimeout(
      RESEND_URL,
      { method: "POST", headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" }, body },
      SEND_TIMEOUT_S,
    );
  } catch (e) {
    throw new ProposalSendError(`Resend could not be reached (${why(e)}), so nothing was sent`);
  }
  const sent = (await answer.json().catch(() => ({}))) as { id?: string; message?: string; error?: string };
  if (!answer.ok)
    throw new ProposalSendError(`Resend refused it: ${oneLine(sent.message || sent.error) || `HTTP ${answer.status}`}`);
  if (!sent.id) throw new ProposalSendError("Resend answered without an email id, so the client may not have it");
  return sent.id;
};

export async function sendProposal(p: Proposal, mailer: Mailer = resendMailer(), at = new Date()): Promise<Proposal[]> {
  const to = (p.email || "").trim();
  if (!isEmail(to)) throw new ProposalSendError("This proposal has no client email: add one in Edit, then send", 400);
  if (!p.letter?.trim())
    throw new ProposalSendError("This proposal has no saved email: open Draft proposal, then Save proposal", 400);
  const mail = mailOf(p);
  await mailer({ to: [to], subject: mail.subject, text: mail.text });
  const next = await editProposal(p.id, sentEdit(p, at));
  if (!next) throw new ProposalSendError(`no proposal with the id ${p.id}`, 404);
  return next;
}

const sendSchema = z.object({ id: proposalId });

const body = async (req: Request): Promise<unknown> => {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
};

export const sendProposalRequest = async (req: Request, mailer?: Mailer) => {
  const parsed = sendSchema.safeParse(await body(req));
  if (!parsed.success) return json({ why: "proposal: send a proposal's id" }, 400);
  const held = (await listProposals()).find((p) => p.id === parsed.data.id);
  if (!held) return json({ why: `no proposal with the id ${parsed.data.id}` }, 404);
  try {
    return json(proposalsView(await sendProposal(held, mailer)));
  } catch (e) {
    if (e instanceof ProposalSendError) return json({ why: e.message }, e.status);
    throw e;
  }
};
