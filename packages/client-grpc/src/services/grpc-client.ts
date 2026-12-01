import type { ClientDefinition } from "@effex/client";
import type { Client as GrpcRawClient, ServiceError } from "@grpc/grpc-js";
import { Metadata } from "@grpc/grpc-js";
import { Duration, Effect } from "effect";
import type {
  GrpcCallOptions,
  GrpcClient,
  GrpcClientOptions,
  GrpcClientRequest,
  GrpcUnaryInvoke,
} from "../types/grpc.js";

type Call = (message: unknown, options?: GrpcCallOptions) => Effect.Effect<unknown, ServiceError>;

/** The unary method names of the generated service, including the original-case aliases. */
function unaryMethods(options: GrpcClientOptions<GrpcRawClient>) {
  const service =
    options.service ??
    (options.client as unknown as { service?: GrpcClientOptions<GrpcRawClient>["service"] })
      .service;
  if (service === undefined) {
    throw new TypeError(
      "grpcClient needs the generated service definition: use a client class with a static `service`, or pass `service`",
    );
  }
  const names = new Set<string>();
  for (const [name, definition] of Object.entries(service)) {
    if (!definition.requestStream && !definition.responseStream) {
      names.add(name);
      if (definition.originalName !== undefined) {
        names.add(definition.originalName);
      }
    }
  }
  return names;
}

function send(
  client: GrpcRawClient,
  names: ReadonlySet<string>,
  defaultTimeout: GrpcCallOptions["timeout"],
) {
  return ({ method, message, metadata, timeout = defaultTimeout }: GrpcClientRequest) => {
    const invoke = (client as unknown as Record<string, GrpcUnaryInvoke | undefined>)[method];
    if (!names.has(method) || invoke === undefined) {
      return Effect.die(new TypeError(`The gRPC client has no unary method ${method}`));
    }
    return Effect.callback<unknown, ServiceError>((resume) => {
      const headers = new Metadata();
      for (const [name, value] of Object.entries(metadata ?? {})) {
        headers.set(name, value);
      }
      const call = invoke.call(
        client,
        message,
        headers,
        timeout === undefined ? {} : { deadline: Date.now() + Duration.toMillis(timeout) },
        (error, value) =>
          resume(error || value === undefined ? Effect.fail(error!) : Effect.succeed(value)),
      );
      return Effect.sync(() => call.cancel());
    });
  };
}

function facade<Generated extends GrpcRawClient>(
  names: ReadonlySet<string>,
  call: (method: string) => Call,
): GrpcClient<Generated> {
  return Object.fromEntries([...names].map((name) => [name, call(name)])) as GrpcClient<Generated>;
}

/**
 * An outbound unary gRPC client built on a generated client class:
 * `UseClient({ token, client: grpcClient({ client: Greeter, address, credentials }) })`. Each unary
 * method of the generated client becomes an Effect function typed by its generated request and
 * reply, and streaming methods are left out. With `UseClient({ middleware })` each call runs the
 * client lifecycle (`auth`, `envelope`, the call, `result`), and middleware rewrites
 * `context.request` (the `method`, `message`, `metadata`, `timeout`) before it is sent, or
 * `context.result` (the reply) after. Interrupting a call cancels it, and closing the client's
 * scope closes the channel.
 */
export function grpcClient<Generated extends GrpcRawClient>(
  options: GrpcClientOptions<Generated>,
): ClientDefinition<GrpcClient<Generated>> {
  const names = unaryMethods(options as unknown as GrpcClientOptions<GrpcRawClient>);
  return {
    intercept: (client, call) => {
      const methods = client as unknown as Record<string, Call>;
      return facade<Generated>(
        names,
        (method) => (message, callOptions) =>
          call({ method, message, ...callOptions }, (request) =>
            methods[request.method]!(request.message, request),
          ),
      );
    },
    acquire: () =>
      Effect.acquireRelease(
        Effect.sync(
          () => new options.client(options.address, options.credentials, options.channelOptions),
        ),
        (client) => Effect.sync(() => client.close()),
      ).pipe(
        Effect.map((client) => {
          const dispatch = send(client, names, options.timeout);
          return facade<Generated>(
            names,
            (method) => (message, callOptions) => dispatch({ method, message, ...callOptions }),
          );
        }),
      ),
  };
}
