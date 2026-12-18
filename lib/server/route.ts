import { guard, refusePhone } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";

type Handler<Args extends unknown[]> = (req: Request, ...args: Args) => unknown | Promise<unknown>;

type PhoneOption = boolean | "anyone" | ((req: Request, body: unknown) => boolean | Promise<boolean>);

type RouteOptions = { phone?: PhoneOption };

export function route<Args extends unknown[]>(
  handler: Handler<Args>,
  options: RouteOptions = {},
): (req: Request, ...args: Args) => Promise<Response> {
  return async (req, ...args) => {
    const refusal = guard(req);
    if (refusal) return refusal;
    if (options.phone && options.phone !== "anyone") {
      const answered =
        typeof options.phone === "function"
          ? await options.phone(
              req,
              await req
                .clone()
                .json()
                .catch(() => undefined),
            )
          : true;
      if (answered) {
        const denied = refusePhone(req);
        if (denied) return denied;
      }
    }
    const result = await handler(req, ...args);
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
  };
}
