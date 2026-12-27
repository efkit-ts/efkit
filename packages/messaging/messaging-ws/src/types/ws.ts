import type { ServiceClass } from "@efkit/core/contracts";
import type {
  ErrorHandlerOptions,
  EventContext,
  EventErrorContext,
  EventHandler,
} from "@efkit/events";
import type * as Effect from "effect/Effect";
import type * as HttpRouter from "effect/http/HttpRouter";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import type * as Layer from "effect/Layer";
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

/** What publishing one event takes beyond its name and data. */
export interface WsPublishOptions {
  readonly source?: string | undefined;
  readonly subject?: string | undefined;
  readonly correlationid?: string | undefined;
  readonly causationid?: string | undefined;
  readonly datacontenttype?: string | undefined;
}

/** Publishes one event to the WebSocket clients whose subscriptions match its name. */
export interface WsPublisher {
  /**
   * Publishes one CloudEvent to every open connection with a matching subscription. A pattern
   * parameter is added to the event data of each connection that matched it.
   */
  publish<T>(eventName: string, data: T, options?: WsPublishOptions): Effect.Effect<void, unknown>;
}

export interface UseWSOptions extends ErrorHandlerOptions {
  readonly server: { readonly url: HttpRouter.PathInput };
  readonly handlers: readonly ServiceClass<WsEventHandler | EventHandler<EventErrorContext>>[];
  readonly codec?: WsCodec;
  /**
   * A socket server for the adapter to serve on, from any platform (for example
   * `NodeSocketServer.layerWebSocket`). Without one, the upgrade is served by the HTTP module of the
   * module that declares this, on whichever HTTP server that module runs.
   */
  readonly connection?: Layer.Layer<SocketServer, unknown>;
}
