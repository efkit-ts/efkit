import type { HttpEventContext } from "@efkit/http";
import { Get } from "@efkit/http";
import { Effect } from "effect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";
import { payloadPath } from "../lib/payload-path.js";
import { UiServer } from "./ui-server.js";

/**
 * The route of a page's payload alone, registered by `@UseUi` beside the pages: a browser that
 * renders the page itself asks for `payloadPath` + the page's address. It runs the same loads as
 * the document, with the page's address and the request's headers as the request a `handle()` reads.
 */
export class UiPayloadHandler {
  handle(
    context: HttpEventContext,
  ): Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown> {
    return Effect.gen(function* () {
      const incoming = yield* HttpServerRequest.toWeb(context.request);
      const { pathname, search } = new URL(incoming.url);
      const address = `/${decodeURIComponent(pathname.slice(payloadPath.length))}`;
      const page = new Request(new URL(address + search, incoming.url), {
        headers: incoming.headers,
      });
      const server = yield* Effect.service(UiServer);
      return yield* server.serve(context, page);
    });
  }
}

Get(`${payloadPath}*`)(UiPayloadHandler);
