import type { MessagingAdapter, MessagingConsumeContext } from "@efkit/messaging";
import type { Schema } from "effect";
import { Effect, Layer } from "effect";
import * as SocketServer from "effect/socket/SocketServer";
import type { WsCodec } from "../types/ws.js";
import { serveConnection } from "../events/serve-connection.js";

export interface WsAdapterOptions {
  readonly codec: WsCodec;
  readonly envelope?: Schema.Constraint;
  /** A socket server for this adapter to serve on. Without one, an HTTP upgrade endpoint serves it. */
  readonly connection?: Layer.Layer<SocketServer.SocketServer, unknown>;
}

/**
 * The consuming side of WebSocket: it serves the connections clients open. With a `connection` it
 * runs on that socket server, whichever platform provides it (Node, Bun). Without one, the HTTP
 * upgrade endpoint the shorthand mounts serves the connections, on whichever HTTP server the
 * application runs (including uWebSockets), and there is nothing to consume. Publishing is not part of it yet.
 */
export class WsAdapter implements MessagingAdapter {
  constructor(private readonly options: WsAdapterOptions) {}

  consume(_dispatch: unknown, _reportError: unknown, context?: MessagingConsumeContext) {
    const { codec, envelope, connection } = this.options;
    if (!connection || !context) {
      return Effect.die(
        new TypeError(
          "WebSocket connections are served by the HTTP upgrade endpoint; pass a connection for the adapter to serve them itself",
        ),
      );
    }
    return Effect.gen(function* () {
      const services = yield* Layer.build(connection);
      const server = yield* SocketServer.SocketServer.pipe(Effect.provideContext(services));
      const serve = serveConnection(context.handlers, codec, envelope);
      return server
        .run((socket) =>
          Effect.andThen(context.ready, serve(context.bus, context.owner, Effect.succeed(socket))),
        )
        .pipe(Effect.asVoid);
    });
  }
}
