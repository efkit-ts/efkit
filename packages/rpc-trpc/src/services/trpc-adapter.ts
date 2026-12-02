import type { RpcAdapter, RpcServeContext } from "@effex/rpc";
import type { AnyTRPCProcedure } from "@trpc/server";
import type { HttpServerRequest } from "effect/http";
import { FetchHandler } from "@effex/http";
import { HostCalls } from "@effex/rpc";
import { initTRPC } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { Effect } from "effect";
import { trpcCall } from "./trpc-call.js";
import { trpcMethods } from "./trpc-methods.js";

export interface TrpcAdapterOptions {
  readonly basePath?: string;
}

/** Serves tRPC procedures through a host-selected Effect HTTP server. */
export class TrpcAdapter implements RpcAdapter {
  readonly #http = new FetchHandler();

  handle(request: HttpServerRequest.HttpServerRequest) {
    return this.#http.handle(request);
  }

  serve({ bus, metadata, registrations, ready }: RpcServeContext) {
    const http = this.#http;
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
        const endpoint = path.slice(0, path.lastIndexOf("/")) || "/";
        return fetchRequestHandler({ req, router, endpoint });
      });
      yield* Effect.addFinalizer(calls.abortAll);
      return Effect.never;
    });
  }
}
