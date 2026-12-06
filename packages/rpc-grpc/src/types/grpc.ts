import type { EventContext, EventHandler } from "@efkit/events";
import type { Metadata } from "@grpc/grpc-js";
import type { Stream } from "effect";
import type { GrpcMessage, GrpcMessageData } from "./message.js";

export interface GrpcMethod {
  readonly service: string;
  readonly rpc: string;
  /** A client-streaming request carries several messages and one response. Defaults to `false`. */
  readonly stream?: boolean;
}

export interface GrpcRequest {
  readonly method: GrpcMethod;
  readonly metadata: Metadata;
}

export interface GrpcPayload<M extends GrpcMessage> {
  readonly metadata: Metadata;
  readonly data: GrpcMessageData<M>;
}

/** A client-streaming payload: `data` is the lazily decoded request messages. */
export interface GrpcStreamPayload<M extends GrpcMessage> {
  readonly metadata: Metadata;
  readonly data: Stream.Stream<GrpcMessageData<M>, unknown>;
}

export interface GrpcRequestContext extends EventContext<GrpcRequest> {
  readonly request: GrpcRequest;
}

export interface GrpcEventContext<M extends GrpcMessage = GrpcMessage> extends GrpcRequestContext {
  payload: GrpcPayload<M>;
}

export interface GrpcStreamContext<M extends GrpcMessage = GrpcMessage> extends GrpcRequestContext {
  payload: GrpcStreamPayload<M>;
}

export interface GrpcEventHandler<
  Request extends GrpcMessage,
  Response extends GrpcMessage,
> extends EventHandler<GrpcEventContext<Request>, GrpcMessageData<Response>> {}

export interface GrpcStreamEventHandler<
  Request extends GrpcMessage,
  Response extends GrpcMessage,
> extends EventHandler<GrpcStreamContext<Request>, GrpcMessageData<Response>> {}

export interface GrpcProtoFile {
  readonly name: string;
  readonly content: string;
}
