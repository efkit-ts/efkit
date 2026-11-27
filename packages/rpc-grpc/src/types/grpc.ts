import type {
  EventContext,
  EventHandler,
  ErrorHandlerOptions,
  EventLifecycle,
  HandlerClass,
} from "@effex/events";
import type { Metadata } from "@grpc/grpc-js";
import type { GrpcMessage, GrpcMessageData } from "./message.js";

export interface GrpcMethod {
  readonly service: string;
  readonly rpc: string;
  readonly unary?: true;
  readonly doc?: string;
}

export interface GrpcRequest {
  readonly method: GrpcMethod;
  readonly metadata: Metadata;
}

export interface GrpcPayload<M extends GrpcMessage> {
  readonly metadata: Metadata;
  readonly data: GrpcMessageData<M>;
}

export interface GrpcRequestContext extends EventContext<GrpcRequest> {
  readonly request: GrpcRequest;
}

export interface GrpcEventContext<M extends GrpcMessage = GrpcMessage> extends GrpcRequestContext {
  payload: GrpcPayload<M>;
}

export interface GrpcEventHandler<
  Request extends GrpcMessage,
  Response extends GrpcMessage,
> extends EventHandler<GrpcEventContext<Request>, GrpcMessageData<Response>> {}

export interface UseGrpcOptions extends ErrorHandlerOptions {
  readonly handlers: readonly HandlerClass[];
  readonly lifecycle?: EventLifecycle;
}

export interface GrpcProtoFile {
  readonly name: string;
  readonly content: string;
}
