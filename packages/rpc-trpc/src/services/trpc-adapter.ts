import type { RpcAdapter, RpcServeContext } from "@effex/rpc";
import type { AnyTRPCProcedure } from "@trpc/server";
import type { Server } from "node:http";
import { HostCalls, listenHttp, schemaCall } from "@effex/rpc";
import { initTRPC } from "@trpc/server";
import { createHTTPHandler } from "@trpc/server/adapters/standalone";
import { Effect } from "effect";
import { trpcMethods } from "./trpc-methods.js";

export interface TrpcAdapterOptions {
  readonly port?: number;
  readonly basePath?: string;
}

/** Serves tRPC procedures on an HTTP server. With a `port` it listens; without one the server is the host's. */
export class TrpcAdapter implements RpcAdapter {
  constructor(
    private readonly server: Server,
    private readonly options: TrpcAdapterOptions,
  ) {}

  serve({ bus, metadata, registrations, ready }: RpcServeContext) {
    const { server, options } = this;
    return Effect.gen(function* () {
      const calls = new HostCalls(yield* Effect.context<never>());
      const trpc = initTRPC.create();
      const procedures: Record<string, AnyTRPCProcedure> = {};
      for (const method of trpcMethods(registrations, metadata)) {
        const call = schemaCall(bus, ready, { source: "trpc", ...method });
        // The tRPC resolver is a host callback.
        const resolve = ({ input, signal }: { input: unknown; signal?: AbortSignal | undefined }) =>
          calls.run(call(input), signal);
        const procedure = trpc.procedure.input((value: unknown) => value);
        procedures[method.name] =
          method.type === "query" ? procedure.query(resolve) : procedure.mutation(resolve);
      }
      const listener = createHTTPHandler({
        router: trpc.router(procedures),
        ...(options.basePath !== undefined && { basePath: options.basePath }),
      });
      server.on("request", listener);
      yield* Effect.addFinalizer(() => Effect.sync(() => void server.off("request", listener)));
      yield* listenHttp(server, options.port);
      yield* Effect.addFinalizer(calls.abortAll);
      return Effect.never;
    });
  }
}
