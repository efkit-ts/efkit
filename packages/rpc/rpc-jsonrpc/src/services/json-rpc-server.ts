import type { LazyOptions, Token } from "@efkit/core/contracts";
import type { RpcAdapterDefinition } from "@efkit/rpc";
import type { HttpRouter } from "effect/http";
import { createToken, lazy } from "@efkit/core/extension";
import { UseHttp } from "@efkit/http";
import { JsonRpcAdapter } from "./json-rpc-adapter.js";
import { jsonRpcHttpHandlers } from "./json-rpc-http-handlers.js";
import { jsonRpcMethods } from "./json-rpc-methods.js";
import { jsonRpcOpenRpc } from "./json-rpc-open-rpc.js";

/** `path` is the endpoint that answers POST requests. It is a value, or read by a generator at bootstrap. */
export type JsonRpcServerOptions = {
  readonly path?: string;
};

/** Checks resolved options; the path keeps the form the generated document describes. */
function jsonRpcPath(options: JsonRpcServerOptions): string | undefined {
  if ("connection" in options || "port" in options) {
    throw new TypeError("JSON-RPC uses the application's HTTP server, not a separate connection");
  }
  const { path } = options;
  if (path !== undefined && (!path.startsWith("/") || /[?#\s]/.test(path))) {
    throw new TypeError("JSON-RPC path must be an absolute path without a query or fragment");
  }
  return path;
}

/**
 * The options known at declaration: a value, or what a generator returns without reading
 * anything. Only they can mount the exact route and describe the generated document.
 */
function knownOptions(
  options: LazyOptions<JsonRpcServerOptions>,
): JsonRpcServerOptions | undefined {
  const input = lazy(options);
  if (input.known) {
    return input.known.value;
  }
  if (typeof options !== "function") {
    return undefined;
  }
  const iterator = options();
  if (Symbol.asyncIterator in iterator) {
    return undefined;
  }
  const first = iterator.next();
  if (!first.done) {
    iterator.return?.(undefined as never);
    return undefined;
  }
  return first.value;
}

/** A JSON-RPC adapter. `token` names it for injection; one is generated when omitted. */
export function jsonRpcServer(
  options: LazyOptions<JsonRpcServerOptions> = {},
  token: Token<JsonRpcAdapter> = createToken<JsonRpcAdapter>("rpc/jsonrpc"),
): RpcAdapterDefinition<JsonRpcAdapter> {
  const known = knownOptions(options);
  const path = known ? jsonRpcPath(known) : undefined;
  return {
    token,
    protocol: "jsonrpc",
    ...(path === undefined ? {} : { settings: { path } }),
    generator: Object.freeze({ methods: jsonRpcMethods, openRpc: jsonRpcOpenRpc }),
    provider: {
      token,
      *use() {
        const resolved = jsonRpcPath(yield* lazy(options));
        // A path read at bootstrap mounts every path, so the adapter checks each request.
        return new JsonRpcAdapter(resolved, known === undefined);
      },
    },
    mount: () =>
      UseHttp({
        handlers: jsonRpcHttpHandlers(
          token,
          known === undefined
            ? ("*" as HttpRouter.PathInput)
            : ((path ?? "/") as HttpRouter.PathInput),
        ),
      }),
  };
}
