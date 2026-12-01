import type { ClientCallContext } from "@effex/client";
import type {
  CallOptions,
  ChannelCredentials,
  ChannelOptions,
  Client,
  ServiceDefinition,
  ServiceError,
  requestCallback,
} from "@grpc/grpc-js";
import type { Duration, Effect } from "effect";

/**
 * A generated gRPC client class: `ProtoGrpcType.greeter.v1.Greeter` from `proto-loader-gen-types`,
 * or the `GreeterClient` of `ts-proto` (grpc-js) or `grpc_tools_node_protoc_ts`. Its methods are
 * where the types come from.
 */
export type GrpcClientConstructor<Generated extends Client = Client> = new (
  address: string,
  credentials: ChannelCredentials,
  options?: Partial<ChannelOptions>,
) => Generated;

type Method = (...parameters: never[]) => unknown;

/** The reply type of a generated unary method: the value its callback receives. */
type Reply<Call extends Method> = Parameters<Call>[number] extends infer Parameter
  ? Parameter extends (error: ServiceError | null, value?: infer Value) => void
    ? Exclude<Value, undefined>
    : never
  : never;

/** A generated method is unary when it takes a reply callback and does not return a request stream. */
type IsUnary<Call extends Method> = [Reply<Call>] extends [never]
  ? false
  : ReturnType<Call> extends { write: unknown }
    ? false
    : true;

export interface GrpcCallOptions {
  /** Sent as call metadata. */
  readonly metadata?: Readonly<Record<string, string>>;
  /** Fails a call that gets no response in time with `DEADLINE_EXCEEDED`. Overrides the client's `timeout`. */
  readonly timeout?: Duration.Input;
}

/**
 * The Effect client of a generated gRPC client: one function per unary method, typed by the
 * generated request and reply. Streaming methods are not part of it.
 */
export type GrpcClient<Generated extends Client> = {
  readonly [
    Name in Exclude<keyof Generated, keyof Client> & string as Generated[Name] extends Method
      ? IsUnary<Generated[Name]> extends true
        ? Name
        : never
      : never
  ]: Generated[Name] extends Method
    ? (
        message: Parameters<Generated[Name]>[0],
        options?: GrpcCallOptions,
      ) => Effect.Effect<Reply<Generated[Name]>, ServiceError>
    : never;
};

/** What one call is, as the client lifecycle sees it: middleware may rewrite it before it is sent. */
export interface GrpcClientRequest extends GrpcCallOptions {
  /** The method name on the generated client, such as `SayHello`. */
  readonly method: string;
  readonly message: unknown;
}

/** The context of one gRPC call. `result` is the decoded reply once the `result` stage runs. */
export interface GrpcCallContext extends ClientCallContext<GrpcClientRequest, unknown> {}

export interface GrpcClientOptions<Generated extends Client> {
  /** The generated client class. */
  readonly client: GrpcClientConstructor<Generated>;
  /**
   * The generated service definition, when the class does not carry it as `service` (the
   * `grpc_tools_node_protoc_ts` output keeps it apart as `GreeterService`).
   */
  readonly service?: ServiceDefinition;
  readonly address: string;
  /** Required: pass `credentials.createInsecure()` explicitly for plaintext development. */
  readonly credentials: ChannelCredentials;
  readonly channelOptions?: Partial<ChannelOptions>;
  /** The default `timeout` of every call. */
  readonly timeout?: Duration.Input;
}

export type GrpcUnaryInvoke = (
  message: unknown,
  metadata: import("@grpc/grpc-js").Metadata,
  options: CallOptions,
  callback: requestCallback<unknown>,
) => import("@grpc/grpc-js").ClientUnaryCall;
