import type { LazyOptions, Token } from "@efkit/core/contracts";
import type { RpcAdapterDefinition } from "@efkit/rpc";
import type { HttpRouter } from "effect/http";
import { createToken, lazy } from "@efkit/core/extension";
import { UseHttp } from "@efkit/http";
import { TrpcAdapter } from "./trpc-adapter.js";
import { trpcHttpHandlers } from "./trpc-http-handlers.js";
import { trpcMethods } from "./trpc-methods.js";

/** `basePath` prefixes every procedure. It is a value, or read by a generator at bootstrap. */
export type TrpcServerOptions = {
  readonly basePath?: string;
};

function withoutTrailingSlashes(path: string): string {
  let end = path.length;
  while (end > 0 && path.codePointAt(end - 1) === 47) {
    end--;
  }
  return path.slice(0, end);
}

/** Checks resolved options; the base path keeps the form the generated document describes. */
function trpcBasePath(options: TrpcServerOptions): string | undefined {
  if ("connection" in options || "port" in options) {
    throw new TypeError("tRPC uses the application's HTTP server, not a separate connection");
  }
  const { basePath } = options;
  if (basePath !== undefined && (!basePath.startsWith("/") || /[?#\s]/.test(basePath))) {
    throw new TypeError("tRPC basePath must be an absolute path without a query or fragment");
  }
  return basePath;
}

/**
 * The options known at declaration: a value, or what a generator returns without reading
 * anything. Only they can mount the exact route and describe the generated document.
 */
function knownOptions(options: LazyOptions<TrpcServerOptions>): TrpcServerOptions | undefined {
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

/** A tRPC adapter. `token` names it for injection; one is generated when omitted. */
export function trpcServer(
  options: LazyOptions<TrpcServerOptions> = {},
  token: Token<TrpcAdapter> = createToken<TrpcAdapter>("rpc/trpc"),
): RpcAdapterDefinition<TrpcAdapter> {
  const known = knownOptions(options);
  const basePath = known ? trpcBasePath(known) : undefined;
  const prefix = withoutTrailingSlashes(basePath ?? "");
  return {
    token,
    protocol: "trpc",
    ...(basePath === undefined ? {} : { settings: { basePath } }),
    generator: Object.freeze({ methods: trpcMethods }),
    provider: {
      token,
      *use() {
        const resolved = trpcBasePath(yield* lazy(options));
        // A base path read at bootstrap mounts every path, so the adapter checks each request.
        return new TrpcAdapter(resolved, known === undefined);
      },
    },
    mount: () =>
      UseHttp({
        handlers: trpcHttpHandlers(
          token,
          known === undefined
            ? ("*" as HttpRouter.PathInput)
            : (`${prefix}/:procedure` as HttpRouter.PathInput),
        ),
      }),
  };
}
