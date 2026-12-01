import type { RpcAdapter, RpcServeContext } from "@effex/rpc";
import type { IncomingMessage, RequestListener, Server } from "node:http";
import type { IServicePort, IServices } from "soap";
import { HostCalls, listenHttp, schemaCall } from "@effex/rpc";
import { Effect } from "effect";
import { listen } from "soap";
import { soapMethods } from "./soap-methods.js";

export interface SoapAdapterOptions {
  readonly path: string;
  readonly wsdl: string;
  readonly port?: number;
}

const fault = {
  Fault: { faultcode: "Server", faultstring: "RPC operation failed", statusCode: 500 },
};

/** Serves SOAP operations on an HTTP server. With a `port` it listens; without one the server is the host's. */
export class SoapAdapter implements RpcAdapter {
  constructor(
    private readonly server: Server,
    private readonly options: SoapAdapterOptions,
  ) {}

  serve({ bus, metadata, registrations, ready }: RpcServeContext) {
    const { server, options } = this;
    return Effect.gen(function* () {
      const calls = new HostCalls(yield* Effect.context<never>());
      const services: IServices = {};
      for (const method of soapMethods(registrations, metadata)) {
        const port: IServicePort = ((services[method.service] ??= {})[method.port] ??= {});
        const call = schemaCall(bus, ready, { source: "soap", ...method });
        // node-soap invokes service methods at the HTTP host boundary.
        port[method.operation] = (
          input: unknown,
          _callback: unknown,
          _headers: unknown,
          request: IncomingMessage,
        ) => {
          const aborted = new AbortController();
          request.once("aborted", () => aborted.abort());
          return calls.run(call(input), aborted.signal).catch(() => {
            throw fault;
          });
        };
      }
      const previous = server.listeners("request") as RequestListener[];
      const installed: RequestListener[] = [];
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          for (const listener of installed) {
            server.off("request", listener);
          }
          for (const listener of previous) {
            if (!server.listeners("request").includes(listener)) {
              server.on("request", listener);
            }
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
              ...(server.listeners("request") as RequestListener[]).filter(
                (listener) => !previous.includes(listener),
              ),
            );
            resume(error ? Effect.fail(error) : Effect.void);
          },
        });
      });
      yield* listenHttp(server, options.port);
      yield* Effect.addFinalizer(calls.abortAll);
      return Effect.never;
    });
  }
}
