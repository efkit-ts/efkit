import type { ClientDefinition } from "@effex/client";
import type { ServiceError } from "@grpc/grpc-js";
import { Client, Metadata } from "@grpc/grpc-js";
import { Duration, Effect } from "effect";
import type {
  GrpcCallOptions,
  GrpcClient,
  GrpcClientOptions,
  GrpcClientRequest,
  GrpcClientService,
} from "../types/grpc.js";

type Call = (message: unknown, options?: GrpcCallOptions) => Effect.Effect<unknown, ServiceError>;

function send(
  client: Client,
  service: GrpcClientService,
  defaultTimeout: GrpcCallOptions["timeout"],
) {
  return ({ method, message, metadata, timeout = defaultTimeout }: GrpcClientRequest) => {
    const codec = service.methods[method];
    if (codec === undefined) {
      return Effect.die(new TypeError(`${service.name} has no method ${method}`));
    }
    return Effect.callback<unknown, ServiceError>((resume) => {
      const headers = new Metadata();
      for (const [name, value] of Object.entries(metadata ?? {})) {
        headers.set(name, value);
      }
      const call = client.makeUnaryRequest(
        `/${service.name}/${method}`,
        (value: unknown) => Buffer.from(codec.encode(value as never)),
        (bytes: Buffer) => codec.decode(bytes),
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

function facade<Service extends GrpcClientService>(
  service: Service,
  call: (method: string) => Call,
): GrpcClient<Service> {
  return Object.fromEntries(
    Object.keys(service.methods).map((name) => [name, call(name)]),
  ) as GrpcClient<Service>;
}

/**
 * An outbound unary gRPC client of one service: `UseClient({ token, client: grpcClient({ service,
 * address, credentials }) })`. Each method of `service` becomes a function typed by its request and
 * reply. With `UseClient({ middleware })` each call runs the client lifecycle (`auth`, `envelope`,
 * the call, `result`), and middleware rewrites `context.request` (the `method`, `message`,
 * `metadata`, `timeout`) before it is sent, or `context.result` (the decoded reply) after.
 * Interrupting a call cancels it, and closing the client's scope fails the calls still in flight.
 */
export function grpcClient<Service extends GrpcClientService>(
  options: GrpcClientOptions<Service>,
): ClientDefinition<GrpcClient<Service>> {
  const { service } = options;
  return {
    intercept: (client, call) => {
      const methods = client as unknown as Record<string, Call>;
      return facade(
        service,
        (method) => (message, callOptions) =>
          call({ service: service.name, method, message, ...callOptions }, (request) =>
            methods[request.method]!(request.message, request),
          ),
      );
    },
    acquire: () =>
      Effect.acquireRelease(
        Effect.sync(
          () => new Client(options.address, options.credentials, options.channelOptions ?? {}),
        ),
        (client) => Effect.sync(() => client.close()),
      ).pipe(
        Effect.map((client) => {
          const dispatch = send(client, service, options.timeout);
          return facade(
            service,
            (method) => (message, callOptions) =>
              dispatch({ service: service.name, method, message, ...callOptions }),
          );
        }),
      ),
  };
}
