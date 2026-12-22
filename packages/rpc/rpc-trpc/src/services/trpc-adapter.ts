import type { RpcAdapter, RpcServeContext } from "@efkit/rpc";
import type { AnyTRPCProcedure } from "@trpc/server";
import type { HttpServerRequest } from "effect/http";
import { FetchHandler } from "@efkit/http";
import { HostCalls } from "@efkit/rpc";
import { initTRPC } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { Effect } from "effect";
import { trpcCall } from "./trpc-call.js";
import { trpcMethods } from "./trpc-methods.js";

function withoutTrailingSlashes(path: string): string {
  let end = path.length;
  while (end > 0 && path.codePointAt(end - 1) === 47) {
    end--;
  }
  return path.slice(0, end);
}

/** Whether `path` is one procedure under `basePath`, the way the declared route would match it. */
function serves(path: string, basePath: string | undefined): boolean {
  const prefix = withoutTrailingSlashes(basePath ?? "");
  return (
    path.length > prefix.length + 1 &&
    path.startsWith(`${prefix}/`) &&
    !path.slice(prefix.length + 1).includes("/")
  );
}

export interface TrpcAdapterOptions {
  readonly basePath?: string;
}

/**
 * Serves tRPC procedures through a host-selected Effect HTTP server. `anyPath` is set when
 * `basePath` was read at bootstrap: the route then matches every path and the adapter
 * answers 404 outside it.
 */
export class TrpcAdapter implements RpcAdapter {
  readonly #http = new FetchHandler();

  constructor(
    readonly basePath?: string,
    private readonly anyPath = false,
  ) {}

  handle(request: HttpServerRequest.HttpServerRequest) {
    return this.#http.handle(request);
  }

  serve({ bus, metadata, registrations, ready }: RpcServeContext) {
    const http = this.#http;
    const { basePath, anyPath } = this;
    return Effect.gen(function* () {
      const calls = new HostCalls(yield* Effect.context<never>());
      const trpc = initTRPC.create();
      const procedures: Record<string, AnyTRPCProcedure> = {};
      for (const method of trpcMethods(registrations, metadata)) {
        const call = trpcCall(bus, ready, method);
        // The tRPC resolver is a host callback.
        const resolve = ({ input, signal }: { input: unknown; signal?: AbortSignal | undefined }) =>
          calls.run(call(input), signal);
        const procedure = trpc.procedure.input((value: unknown) => value);
        procedures[method.name] =
          method.type === "query" ? procedure.query(resolve) : procedure.mutation(resolve);
      }
      const router = trpc.router(procedures);
      yield* http.prepare((req) => {
        const path = new URL(req.url).pathname;
        if (anyPath && !serves(path, basePath)) {
          return Promise.resolve(new Response(null, { status: 404 }));
        }
        const endpoint = anyPath
          ? withoutTrailingSlashes(basePath ?? "/") || "/"
          : path.slice(0, path.lastIndexOf("/")) || "/";
        return fetchRequestHandler({ req, router, endpoint });
      });
      yield* Effect.addFinalizer(calls.abortAll);
      return Effect.never;
    });
  }
}
