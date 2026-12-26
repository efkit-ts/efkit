import type { MessagingAdapter, MessagingConsumeContext } from "@efkit/messaging";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SocketServer from "effect/socket/SocketServer";
import type { WsHub } from "../types/ws-hub.js";
import type { WsCodec, WsPublishOptions, WsPublisher } from "../types/ws.js";
import { serveConnection } from "../events/serve-connection.js";
import { createWsHub } from "./ws-hub.js";

export interface WsAdapterOptions {
  readonly codec: WsCodec;
  /** A socket server for this adapter to serve on. Without one, an HTTP upgrade endpoint serves it. */
  readonly connection?: Layer.Layer<SocketServer.SocketServer, unknown>;
  /** The shared hub when the adapter and its endpoint come from one `ws()` definition. */
  readonly hub?: WsHub | undefined;
}

/**
 * The consuming side of WebSocket: it serves the connections clients open. With a `connection` it
 * runs on that socket server, whichever platform provides it (Node, Bun). Without one, the HTTP
 * upgrade endpoint the shorthand mounts serves the connections, on whichever HTTP server the
 * application runs (including uWebSockets), and there is nothing to consume. `publish` sends an
 * event to the connections whose subscription patterns match its name.
 */
export class WsAdapter implements MessagingAdapter, WsPublisher {
  private readonly hub: WsHub;

  constructor(private readonly options: WsAdapterOptions) {
    this.hub = options.hub ?? createWsHub(options.codec);
  }

  publish<T>(eventName: string, data: T, options?: WsPublishOptions) {
    return this.hub.publish(eventName, data, options);
  }

  consume(_dispatch: unknown, _reportError: unknown, context?: MessagingConsumeContext) {
    const { codec, connection } = this.options;
    if (!connection || !context) {
      return Effect.die(
        new TypeError(
          "WebSocket connections are served by the HTTP upgrade endpoint; pass a connection for the adapter to serve them itself",
        ),
      );
    }
    const hub = this.hub;
    return Effect.gen(function* () {
      const services = yield* Layer.build(connection);
      const server = yield* SocketServer.SocketServer.pipe(Effect.provideContext(services));
      const serve = serveConnection(context.handlers, codec, hub);
      return server
        .run((socket) =>
          Effect.andThen(context.ready, serve(context.bus, context.owner, Effect.succeed(socket))),
        )
        .pipe(Effect.asVoid);
    });
  }
}
