import type { Token } from "@effex/core/contracts";
import type { EventContext } from "@effex/events";
import type { RpcServerDefinition } from "@effex/rpc";
import type { IncomingMessage, RequestListener } from "node:http";
import type { IServices, IServicePort } from "soap";
import { ApplicationReadiness } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import { Context, Effect, Schema } from "effect";
import { Server } from "node:http";
import { listen } from "soap";
import { SoapOperation } from "../decorators/operation.js";

export interface SoapServerOptions {
  readonly connection: Server | Token<Server>;
  readonly path: string;
  readonly wsdl: string;
  readonly port?: number;
}

export function soapServer(options: SoapServerOptions): RpcServerDefinition {
  const { connection } = options;
  const token =
    typeof connection === "symbol" || typeof connection === "function" || Context.isKey(connection);
  if (
    (!token && !(connection instanceof Server)) ||
    !options.path?.startsWith("/") ||
    typeof options.wsdl !== "string" ||
    !options.wsdl.includes("definitions")
  ) {
    throw new TypeError("soapServer requires an HTTP Server, path and WSDL");
  }
  return {
    compile: (graph, registration) => {
      const owners = EventModule.getHandlerOwners(graph);
      const names = new Set<string>();
      const methods = registration.handlers.map((handler) => {
        const method = graph.metadata.get(SoapOperation.declaration, handler);
        if (!method || owners.get(handler) !== registration.owner) {
          throw new TypeError(`${handler.name} must declare a SOAP operation`);
        }
        const name = `${method.service}.${method.port}.${method.operation}`;
        if (names.has(name)) {
          throw new Error(`Duplicate SOAP operation ${name}`);
        }
        names.add(name);
        return { ...method, event: EventModule.getEvent(handler, graph.metadata)! };
      });
      return {
        schema: { protocol: "soap", namespace: registration.namespace, wsdl: options.wsdl },
        inject: token ? [connection] : [],
        start: (bus, injected: Server) =>
          Effect.gen(function* () {
            const server = token ? injected : (connection as Server);
            if (!(server instanceof Server)) {
              return yield* Effect.die(
                new TypeError("SOAP connection must resolve to an HTTP Server"),
              );
            }
            const environment = yield* Effect.context<never>();
            const readiness = yield* ApplicationReadiness;
            const services: IServices = {};
            const active = new Set<AbortController>();
            for (const method of methods) {
              const service = (services[method.service] ??= {});
              const port: IServicePort = (service[method.port] ??= {});
              const dispatch = bus.prepareContextDispatch<EventContext<unknown>>(method.event, {
                source: "soap",
                module: registration.owner,
              });
              port[method.operation] = (
                input: unknown,
                _callback: unknown,
                _headers: unknown,
                request: IncomingMessage,
              ) => {
                const controller = new AbortController();
                active.add(controller);
                const abort = () => {
                  controller.abort();
                };
                request.once("aborted", abort);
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
                      source: "soap",
                      module: registration.owner,
                      step: "rpc.request",
                    }),
                  ),
                );
                // node-soap invokes service methods at the HTTP host boundary.
                return Effect.runPromise(work.pipe(Effect.provideContext(environment)), {
                  signal: controller.signal,
                })
                  .catch(() => {
                    throw {
                      Fault: {
                        faultcode: "Server",
                        faultstring: "RPC operation failed",
                        statusCode: 500,
                      },
                    };
                  })
                  .finally(() => {
                    active.delete(controller);
                    request.off("aborted", abort);
                  });
              };
            }
            const previous = server
              .listeners("request")
              .map((listener) => listener as RequestListener);
            const installed: RequestListener[] = [];
            yield* Effect.addFinalizer(() =>
              Effect.gen(function* () {
                for (const controller of active) {
                  controller.abort();
                }
                for (const listener of installed) {
                  server.off("request", listener);
                }
                for (const listener of previous) {
                  if (!server.listeners("request").includes(listener)) {
                    server.on("request", listener);
                  }
                }
                if (options.port !== undefined) {
                  yield* Effect.callback<void>((resume) => {
                    server.close(() => resume(Effect.void));
                  });
                }
              }),
            );
            yield* Effect.callback<void, unknown>((resume) => {
              listen(server, {
                path: options.path,
                services,
                xml: options.wsdl,
                suppressStack: true,
                returnFault: true,
                callback: (error: unknown) => {
                  installed.push(
                    ...server
                      .listeners("request")
                      .map((listener) => listener as RequestListener)
                      .filter((listener) => !previous.includes(listener)),
                  );
                  resume(error ? Effect.fail(error) : Effect.void);
                },
              });
            });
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
