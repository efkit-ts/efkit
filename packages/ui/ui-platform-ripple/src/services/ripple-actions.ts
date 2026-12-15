import type { HttpEventContext } from "@efkit/http";
import type { HandleRpcOptions } from "@ripple-ts/adapter/rpc";
import { Post } from "@efkit/http";
import { UiServer } from "@efkit/ui-platform";
import { handle_rpc_request } from "@ripple-ts/adapter/rpc";
import { Effect } from "effect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";
import { executeServerFunction } from "ripple/server";
import { rippleRpcPath } from "../lib/ripple-rpc-path.js";
import { uiPageHeader } from "../lib/ui-page-header.js";
import { RippleRpc } from "./ripple-rpc.js";

type ServerFunction = (...args: never[]) => unknown;

/** The `_$_server_$_` exports of the `.tsrx` modules with `module server`, by root-relative path. */
export type RippleServerFunctions = Record<string, Record<string, ServerFunction>>;

/**
 * Serves Ripple's server functions over HTTP. Each call runs in the environment of the page the
 * browser names; a call that names no page, or a function nobody declared, is not found.
 */
export class RippleActions {
  handle(
    context: HttpEventContext,
  ): Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown> {
    return Effect.gen(function* () {
      const { lookup, asyncContext } = yield* Effect.service(RippleRpc);
      const web = yield* HttpServerRequest.toWeb(context.request);
      const page = web.headers.get(uiPageHeader);
      const server = page ? yield* Effect.service(UiServer) : undefined;
      const environment = server
        ? yield* server.scope(new URL(page!, "http://localhost").pathname)
        : undefined;
      const options: HandleRpcOptions = {
        resolveFunction: (hash) => {
          const entry = lookup.get(hash);
          const fn = entry?.serverObj[entry.funcName];
          return typeof fn === "function" && environment
            ? (...args: unknown[]) => environment.run(() => fn(...args))
            : null;
        },
        executeServerFunction: executeServerFunction as HandleRpcOptions["executeServerFunction"],
        asyncContext,
        trustProxy: false,
      };
      return HttpServerResponse.fromWeb(
        yield* Effect.promise(() => handle_rpc_request(web, options)),
      );
    });
  }
}

Post(`${rippleRpcPath}:hash`)(RippleActions);
