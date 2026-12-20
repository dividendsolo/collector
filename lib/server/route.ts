import type { z } from "zod";
import { guard, refusePhone } from "@/lib/server/guard";
import { refusalOf } from "@/lib/server/refusal";
import { json } from "@/lib/server/respond";

type Handler<Args extends unknown[]> = (req: Request, ...args: Args) => unknown | Promise<unknown>;

type BodyHandler<T, Args extends unknown[]> = (body: T, req: Request, ...args: Args) => unknown | Promise<unknown>;

type PhoneFn = (req: Request, body: unknown) => boolean | Promise<boolean>;
type PhoneOption = boolean | "anyone" | PhoneFn;

type Options = { phone?: PhoneOption; json?: boolean };

type BodyOptions<T> = Options & { body?: z.ZodType<T> };

export type RouteFn<Args extends unknown[]> = (req: Request, ...args: Args) => Promise<Response>;

const settle = async (work: () => unknown | Promise<unknown>): Promise<Response> => {
  try {
    const result = await work();
    if (result instanceof Response) {
      const headers = new Headers(result.headers);
      headers.set("Cache-Control", "no-store");
      return new Response(result.body, {
        status: result.status,
        statusText: result.statusText,
        headers,
      });
    }
    return json(result);
  } catch (error) {
    const refusal = refusalOf(error);
    if (!refusal) throw error;
    return json({ why: refusal.why }, refusal.status);
  }
};

type Read = { parsed: true; value: unknown } | { parsed: false };

const readBody = async (req: Request): Promise<Read> => {
  const text = await req.text().catch(() => "");
  if (!text.trim()) return { parsed: true, value: undefined };
  try {
    return { parsed: true, value: JSON.parse(text) };
  } catch {
    return { parsed: false };
  }
};

const bodyOf = (read: Read) => (read.parsed ? read.value : undefined);

const issueOf = (error: { issues: { path: PropertyKey[]; message: string }[] }) => {
  const [first] = error.issues;
  return first ? `${first.path.join(".") || "body"}: ${first.message}` : "the body does not match";
};

const phoneNeedsBody = (options: Options) => typeof options.phone === "function";

const askPhone = async (req: Request, body: unknown, phone: PhoneOption | undefined) => {
  if (!phone || phone === "anyone") return null;
  const asked = typeof phone === "function" ? await phone(req, body) : true;
  return asked ? refusePhone(req) : null;
};

export function route<Args extends unknown[]>(handler: Handler<Args>, options: Options = {}): RouteFn<Args> {
  return async (req, ...args) => {
    const refused = guard(req);
    if (refused) return refused;
    const body = phoneNeedsBody(options) ? bodyOf(await readBody(req)) : undefined;
    const denied = await askPhone(req, body, options.phone);
    if (denied) return denied;
    return settle(() => handler(req, ...args));
  };
}

export function write<T, Args extends unknown[]>(
  handler: BodyHandler<T, Args>,
  options: BodyOptions<T> & { body: z.ZodType<T> },
): RouteFn<Args>;

export function write<Args extends unknown[]>(handler: Handler<Args>, options?: BodyOptions<never>): RouteFn<Args>;

export function write(
  handler: BodyHandler<unknown, unknown[]> | Handler<unknown[]>,
  options: BodyOptions<unknown> = {},
): RouteFn<unknown[]> {
  return async (req, ...args) => {
    const refused = guard(req);
    if (refused) return refused;
    const read: Read =
      options.body || phoneNeedsBody(options) ? await readBody(req) : { parsed: true, value: undefined };
    const denied = await askPhone(req, bodyOf(read), options.phone);
    if (denied) return denied;
    if (options.json && !req.headers.get("content-type")?.startsWith("application/json"))
      return json({ why: "a write comes as JSON" }, 404);
    if (!options.body) return settle(() => (handler as Handler<unknown[]>)(req, ...args));
    if (!read.parsed) return json({ why: "the body is JSON" }, 400);
    const parsed = options.body.safeParse(read.value);
    if (!parsed.success) return json({ why: issueOf(parsed.error) }, 400);
    return settle(() => (handler as BodyHandler<unknown, unknown[]>)(parsed.data, req, ...args));
  };
}
