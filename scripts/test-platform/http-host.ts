import type { Etag, HttpPlatform, HttpServer, HttpServerError } from "effect/http";
import { Effect, Layer } from "effect";
import { currentPlatform, type TestPlatform } from "./platform.js";

export type HttpHost = HttpServer.HttpServer | HttpPlatform.HttpPlatform | Etag.Generator;

/** The HTTP and WebSocket server of the platform, on a free port. */
export function httpHost(
  platform: TestPlatform = currentPlatform,
): Layer.Layer<HttpHost, HttpServerError.ServeError> {
  return Layer.unwrap(
    Effect.promise(async () => {
      if (platform === "bun") {
        // Shutdown interrupts open requests and sockets at once, on every host: a graceful drain
        // would wait for streaming responses, such as SSE, that never end on their own.
        return (await import("@effect/platform-bun/BunHttpServer")).layer({
          port: 0,
          disablePreemptiveShutdown: true,
        });
      }
      const NodeHttpServer = await import("@effect/platform-node/NodeHttpServer");
      if (platform === "uws") {
        const uws = await import("@efkit/http-uws");
        return Layer.merge(uws.layer({ port: 0 }), NodeHttpServer.layerHttpServices);
      }
      const { createServer } = await import("node:http");
      return NodeHttpServer.layer(createServer, { port: 0, disablePreemptiveShutdown: true });
    }),
  );
}
