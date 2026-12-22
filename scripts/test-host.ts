// The HTTP host of the test suites, imported as `#test-host`. A test is written against Effect's
// platform-agnostic `HttpServer`; the runner picks the adapter an application's runtime would
// provide: Bun's server on Bun, `node:http` on Node, and uWebSockets on Node when
// `EFKIT_TEST_HOST=uws`, for HTTP and WebSocket alike.
import type { Etag, HttpPlatform, HttpServer, HttpServerError } from "effect/http";
import { Effect, Layer } from "effect";

export function testHost(): Layer.Layer<
  HttpServer.HttpServer | HttpPlatform.HttpPlatform | Etag.Generator,
  HttpServerError.ServeError
> {
  return Layer.unwrap(
    Effect.promise(async () => {
      if ("bun" in process.versions) {
        // Shutdown interrupts open requests and sockets at once, on every host: a graceful drain
        // would wait for streaming responses, such as SSE, that never end on their own.
        return (await import("@effect/platform-bun/BunHttpServer")).layer({
          port: 0,
          disablePreemptiveShutdown: true,
        });
      }
      const { NodeHttpServer } = await import("@effect/platform-node");
      if (process.env.EFKIT_TEST_HOST === "uws") {
        const uws = await import("@efkit/http-uws");
        return Layer.merge(uws.layer({ port: 0 }), NodeHttpServer.layerHttpServices);
      }
      const { createServer } = await import("node:http");
      return NodeHttpServer.layer(createServer, { port: 0, disablePreemptiveShutdown: true });
    }),
  );
}
