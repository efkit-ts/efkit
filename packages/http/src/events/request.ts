import type { HttpServerRequest } from "effect/http";

/** @deprecated HTTP handlers receive HttpEventContext directly. */
export class HttpRequestEvent {
  constructor(
    readonly request: HttpServerRequest.HttpServerRequest,
    readonly params: Readonly<Record<string, string | undefined>>,
  ) {}
}
