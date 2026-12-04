import type { ServiceClass } from "@efkit/core/contracts";
import type {
  ErrorHandlerOptions,
  EventContext,
  EventErrorContext,
  EventHandler,
} from "@efkit/events";
import type { Layer, Schema } from "effect";
import type { HttpRouter, HttpServerRequest } from "effect/http";
import type { Socket } from "effect/socket/Socket";
import type { SocketServer } from "effect/socket/SocketServer";

export type WsFrame = string | Uint8Array;

export interface WsCodec {
  decode(frame: WsFrame): unknown;
  encode(message: unknown): WsFrame;
}

export interface WsConnectionContext {
  /** The HTTP upgrade request. Absent when the adapter serves its own `SocketServer`. */
  readonly request?: HttpServerRequest.HttpServerRequest;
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
  /**
   * A socket server for the adapter to serve on, from any platform (for example
   * `NodeSocketServer.layerWebSocket`). Without one, the upgrade is served by the HTTP module of the
   * module that declares this, on whichever HTTP server that module runs.
   */
  readonly connection?: Layer.Layer<SocketServer, unknown>;
}
