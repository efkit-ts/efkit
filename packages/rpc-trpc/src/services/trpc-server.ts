import type { Token } from "@effex/core/contracts";
import type { EventContext } from "@effex/events";
import type { RpcServerDefinition } from "@effex/rpc";
import type { AnyTRPCProcedure } from "@trpc/server";
import { ApplicationReadiness } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import { toJsonSchemas } from "@effex/schema";
import { initTRPC } from "@trpc/server";
import { createHTTPHandler } from "@trpc/server/adapters/standalone";
import { Context, Effect, JsonSchema, Schema } from "effect";
import { Server } from "node:http";
import { TrpcProcedure } from "../decorators/procedure.js";

export interface TrpcServerOptions {
  readonly connection: Server | Token<Server>;
  readonly port?: number;
  readonly basePath?: string;
}

export function trpcServer(options: TrpcServerOptions): RpcServerDefinition {
  const { connection } = options;
  const token =
    typeof connection === "symbol" || typeof connection === "function" || Context.isKey(connection);
  if (!token && !(connection instanceof Server)) {
    throw new TypeError("trpcServer requires an HTTP Server instance or injection token");
  }
  return {
    compile: (graph, registration) => {
      const owners = EventModule.getHandlerOwners(graph);
      const names = new Set<string>();
      const methods = registration.handlers.map((handler) => {
        const procedure = graph.metadata.get(TrpcProcedure.declaration, handler);
        if (!procedure || owners.get(handler) !== registration.owner) {
          throw new TypeError(`${handler.name} must declare a tRPC procedure`);
        }
        if (names.has(procedure.name)) {
          throw new Error(`Duplicate tRPC procedure ${procedure.name}`);
        }
        names.add(procedure.name);
        return { ...procedure, event: EventModule.getEvent(handler, graph.metadata)! };
      });
      const [first, ...rest] = methods.flatMap((method) => [method.input, method.output]);
      const document = first
        ? JsonSchema.toMultiDocumentOpenApi3_1(toJsonSchemas([first, ...rest]))
        : { schemas: [], definitions: {} };
      const paths = Object.fromEntries(
        methods.map((method, index) => {
          const input = document.schemas[index * 2]!;
          return [
            `${options.basePath ?? "/"}${method.name}`,
            {
              [method.type === "query" ? "get" : "post"]: {
                operationId: method.name,
                ...(method.type === "query"
                  ? {
                      parameters: [
                        {
                          name: "input",
                          in: "query",
                          content: { "application/json": { schema: input } },
                        },
                      ],
                    }
                  : { requestBody: { content: { "application/json": { schema: input } } } }),
                responses: {
                  "200": {
                    description: "tRPC result envelope",
                    content: {
                      "application/json": {
                        schema: {
                          type: "object",
                          required: ["result"],
                          properties: {
                            result: {
                              type: "object",
                              required: ["data"],
                              properties: {
                                data: document.schemas[index * 2 + 1]!,
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          ];
        }),
      );
      return {
        schema: {
          protocol: "trpc",
          namespace: registration.namespace,
          openapi: "3.1.0",
          info: { title: registration.namespace, version: "1.0.0" },
          paths,
          components: { schemas: document.definitions },
        },
        inject: token ? [connection] : [],
        start: (bus, injected: Server) =>
          Effect.gen(function* () {
            const server = token ? injected : (connection as Server);
            if (!(server instanceof Server)) {
              return yield* Effect.die(
                new TypeError("tRPC connection must resolve to an HTTP Server"),
              );
            }
            const environment = yield* Effect.context<never>();
            const readiness = yield* ApplicationReadiness;
            const trpc = initTRPC.create();
            const procedures: Record<string, AnyTRPCProcedure> = {};
            const active = new Set<AbortController>();
            for (const method of methods) {
              const dispatch = bus.prepareContextDispatch<EventContext<unknown>>(method.event, {
                source: "trpc",
                module: registration.owner,
              });
              const resolve = ({
                input,
                signal,
              }: {
                input: unknown;
                signal?: AbortSignal | undefined;
              }) => {
                const controller = new AbortController();
                active.add(controller);
                const abort = () => {
                  controller.abort();
                };
                signal?.addEventListener("abort", abort, { once: true });
                if (signal?.aborted) {
                  abort();
                }
                const work = Effect.andThen(
                  readiness.ready,
                  Effect.flatMap(
                    Schema.decodeUnknownEffect(method.input)(input) as Effect.Effect<
                      unknown,
                      unknown
                    >,
                    (payload) =>
                      dispatch((store) => ({ input, payload, store, result: undefined })),
                  ),
                ).pipe(
                  Effect.flatMap(
                    (result) =>
                      Schema.encodeUnknownEffect(method.output)(result) as Effect.Effect<
                        unknown,
                        unknown
                      >,
                  ),
                  Effect.catchCause((cause) =>
                    bus.reportError(cause, {
                      source: "trpc",
                      module: registration.owner,
                      step: "rpc.request",
                    }),
                  ),
                );
                // The tRPC resolver is a host callback.
                return Effect.runPromise(work.pipe(Effect.provideContext(environment)), {
                  signal: controller.signal,
                }).finally(() => {
                  active.delete(controller);
                  signal?.removeEventListener("abort", abort);
                });
              };
              const procedure = trpc.procedure.input((value: unknown) => value);
              procedures[method.name] =
                method.type === "query" ? procedure.query(resolve) : procedure.mutation(resolve);
            }
            const listener = createHTTPHandler({
              router: trpc.router(procedures),
              ...(options.basePath !== undefined && { basePath: options.basePath }),
            });
            yield* Effect.addFinalizer(() =>
              Effect.gen(function* () {
                server.off("request", listener);
                for (const controller of active) {
                  controller.abort();
                }
                if (options.port !== undefined) {
                  yield* Effect.callback<void>((resume) => {
                    server.close(() => resume(Effect.void));
                  });
                }
              }),
            );
            server.on("request", listener);
            if (options.port !== undefined) {
              yield* Effect.callback<void, Error>((resume) => {
                const onError = (error: Error) => {
                  resume(Effect.fail(error));
                };
                server.once("error", onError);
                server.listen(options.port, "127.0.0.1", () => {
                  server.off("error", onError);
                  resume(Effect.void);
                });
                return Effect.sync(() => {
                  server.off("error", onError);
                });
              });
            }
            return Effect.never;
          }),
      };
    },
  };
}
