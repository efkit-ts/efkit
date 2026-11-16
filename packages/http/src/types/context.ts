import type { EventContext } from "@effex/events";
import type { HttpServerRequest } from "effect/http";

export interface HttpEventContext extends EventContext<HttpServerRequest.HttpServerRequest> {
  readonly request: HttpServerRequest.HttpServerRequest;
  readonly params: Readonly<Record<string, string | undefined>>;
  readonly query: Readonly<Record<string, string | readonly string[] | undefined>>;
  readonly headers: Readonly<Record<string, string | undefined>>;
}
