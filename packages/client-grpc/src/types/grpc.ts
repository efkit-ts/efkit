import type { ClientCallContext } from "@effex/client";
import type { ChannelCredentials, ChannelOptions, ServiceError } from "@grpc/grpc-js";
import type { Duration, Effect } from "effect";

/** How one RPC's messages are encoded: any protobuf toolchain, generated or hand-written. */
export interface GrpcClientMethod<Request = never, Response = unknown> {
  readonly encode: (message: Request) => Uint8Array;
  readonly decode: (bytes: Uint8Array) => Response;
}

export type GrpcClientMethods = Readonly<Record<string, GrpcClientMethod<never, unknown>>>;

/** A gRPC service: its full name (`package.Service`) and its methods, whose types the client infers. */
export interface GrpcClientService<Methods extends GrpcClientMethods = GrpcClientMethods> {
  readonly name: string;
  readonly methods: Methods;
}

export interface GrpcCallOptions {
  /** Sent as call metadata. */
  readonly metadata?: Readonly<Record<string, string>>;
  /** Fails a call that gets no response in time with `DEADLINE_EXCEEDED`. Overrides the client's `timeout`. */
  readonly timeout?: Duration.Input;
}

/** The client of a service: one function per method, typed by that method's request and reply. */
export type GrpcClient<Service extends GrpcClientService> = {
  readonly [
    Name in keyof Service["methods"] & string
  ]: Service["methods"][Name] extends GrpcClientMethod<infer Request, infer Response>
    ? (message: Request, options?: GrpcCallOptions) => Effect.Effect<Response, ServiceError>
    : never;
};

/** What one call is, as the client lifecycle sees it: middleware may rewrite it before it is sent. */
export interface GrpcClientRequest extends GrpcCallOptions {
  readonly service: string;
  readonly method: string;
  readonly message: unknown;
}

/** The context of one gRPC call. `result` is the decoded reply once the `result` stage runs. */
export interface GrpcCallContext extends ClientCallContext<GrpcClientRequest, unknown> {}

export interface GrpcClientOptions<Service extends GrpcClientService> {
  readonly service: Service;
  readonly address: string;
  /** Required: pass `credentials.createInsecure()` explicitly for plaintext development. */
  readonly credentials: ChannelCredentials;
  readonly channelOptions?: ChannelOptions;
  /** The default `timeout` of every call. */
  readonly timeout?: Duration.Input;
}
