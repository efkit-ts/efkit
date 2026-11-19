import type { ServiceClass } from "@effex/core/contracts";
import type {
  ErrorHandlerOptions,
  EventContext,
  EventErrorContext,
  EventHandler,
} from "@effex/events";
import type { Socket } from "effect/socket/Socket";
import type { HttpRouter, HttpServerRequest } from "effect/http";
import type { Schema } from "effect";

export type WsFrame = string | Uint8Array;

export interface WsCodec {
  decode(frame: WsFrame): unknown;
  encode(message: unknown): WsFrame;
}

export interface WsConnectionContext {
  readonly request: HttpServerRequest.HttpServerRequest;
  readonly socket: Socket;
}

export interface WsFrameContext<I = WsFrame> extends EventContext<I>, WsConnectionContext {
  readonly rawMessage: WsFrame;
}

export interface WsEventContext<M = unknown> extends WsFrameContext<M> {
  readonly parent?: WsFrameContext;
  readonly message: M;
}

export interface WsEventHandler<M = unknown, R = unknown> extends EventHandler<
  WsEventContext<M>,
  R
> {}

export interface UseWSOptions extends ErrorHandlerOptions {
  readonly server: { readonly url: HttpRouter.PathInput };
  readonly handlers: readonly ServiceClass<WsEventHandler | EventHandler<EventErrorContext>>[];
  readonly codec?: WsCodec;
  readonly envelope?: Schema.Constraint;
}
