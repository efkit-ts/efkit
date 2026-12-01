import type { EventContext } from "@effex/events";
import type { Effect } from "effect";

/** The context of one client call. Stages rewrite `request` before it is sent and `result` after. */
export interface ClientCallContext<
  Request = unknown,
  Response = unknown,
> extends EventContext<Request> {
  request: Request;
  readonly send: (request: Request) => Effect.Effect<Response, unknown>;
}

/**
 * Runs one outbound call through the client lifecycle: `send` is the facade's own operation, and
 * the middleware may rewrite the request first and the response after.
 */
export type ClientIntercept = <Request, Response, E>(
  request: Request,
  send: (request: Request) => Effect.Effect<Response, E>,
) => Effect.Effect<Response, E>;
