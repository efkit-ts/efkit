# @effex/http-uws

Experimental HTTP transport for Effect 4.2.0 on uWebSockets.js. This package
provides Effect's existing `HttpServer` service. It is a pure Effect integration:
no Effex modules, decorators, process runner or
dependency on Effex core or app.

This package was renamed from `@effex/platform-uws`; update dependency
declarations and imports to `@effex/http-uws`. No compatibility alias is provided.

For a complete decorated application with constructor DI and signal-aware
shutdown, see the [runnable example](../../apps/example-uws/README.md).

```ts
import { NodeRuntime } from "@effect/platform-node";
import * as UwsHttpServer from "@effex/http-uws";
import { Effect } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";

const program = Effect.scoped(
  Effect.gen(function* () {
    yield* HttpServer.serveEffect(Effect.succeed(HttpServerResponse.text("Hello")));
    yield* Effect.never;
  }),
).pipe(Effect.provide(UwsHttpServer.layer({ port: 3000 })));

NodeRuntime.runMain(program);
```

Neither importing this package nor constructing its Layer starts a listener.
Acquiring the Layer binds the port; serving installs the HTTP application.
Requests before serving receive 503. Each server can serve once.

## Runtime versus platform services

uWebSockets.js is a native Node.js addon, not a JavaScript runtime like Node or
Bun. This package can follow Effect's platform conventions while reusing Node's
implementations rather than implementing a separate operating-system platform.

- The application selects `NodeRuntime.runMain` from `@effect/platform-node`.
  Effect owns signal interruption, error reporting, teardown and exit codes.
  The runner does not provide services or start HTTP.
- `layer(options)` provides only `HttpServer`, implemented using uWebSockets.js.
- `NodeServices.layer` from `@effect/platform-node` supplies `FileSystem`, `Path`,
  `ChildProcessSpawner`, `Stdio` and `Terminal`. It does not supply an HTTP server.
  Programs needing those capabilities can depend on that package and explicitly
  provide its Layer alongside the uWS Layer. This HTTP example does not need it.

The host can explicitly provide both services with
`Effect.provide([NodeServices.layer, UwsHttpServer.layer(options)])`.
Only the application needs to depend on `@effect/platform-node`; the transport
package does not depend on it or alias its runner.

## Options and deployment

- `port`: listening port; use `0` for an OS-assigned port.
- `host`: numeric IPv4/IPv6 address, default `127.0.0.1`. Hostnames are not accepted.
- `tls`: optional `keyFile` and `certFile` paths. Omit it for HTTP.

To serve HTTPS directly:

```ts
UwsHttpServer.layer({
  host: "127.0.0.1",
  port: 8443,
  tls: { keyFile: "/secure/server.key", certFile: "/secure/server.crt" },
});
```

uWS loads the PEM private key and certificate chain when the Layer is acquired;
missing or invalid files fail startup. Protect the private key using filesystem
permissions and do not commit it. Changing certificate files requires restarting
the server; automatic certificate reload is not supported. Requests report
`https` and WebSocket upgrades use the same TLS listener (`wss`). The transport
does not interpret forwarded protocol headers.

Effect's `HttpServer.formatAddress` defaults to an `http://` scheme because its
socket address does not contain TLS information. Use the configured TLS setting
when constructing an HTTPS URL; `@effex/http` logs the socket address without a
scheme.

Requires Node.js 24+ and a platform supported by uWebSockets.js's native addon.
The package opts into Node types because it is a native Node transport, not a
portable runtime library. uWebSockets.js is pinned to GitHub tag `v20.70.0`;
`v20.71.0` has a broken ESM entrypoint and is not used.

## Supported behavior

- Effect HTTP handlers, middleware, request-local services and error responses.
- Synchronous snapshots of native request metadata before its callback returns.
- Native buffered JSON, text, URL-encoded and ArrayBuffer reads, with shared
  owned bytes across repeated reads and modified request views.
- Streamed request bodies with lazily constructed Web streams, native pause/resume
  and copied borrowed buffers.
- Effect's existing multipart body decoding. Persisted
  multipart files additionally require filesystem/path services from the host.
- Standard `HttpIncomingMessage.MaxBodySize` for buffered body reads. There is no
  implicit request-size limit; configure this reference for untrusted payloads.
- Response status/headers, separate `Set-Cookie` headers, HEAD and bodyless statuses.
- Streamed responses with native backpressure, including known content lengths.
- WebSocket upgrades through `HttpServerRequest.upgrade`, with text and binary
  messages represented as Effect `Socket` frames.
- Disconnect interruption and request-scope cleanup. Closing the serving scope
  closes native connections, interrupts active fibers and awaits their finalizers.

When used with `@effex/http` error handlers, the adapter reports native write
and request-scope cleanup failures to the owning module. If the response head
has not been written, the handler can supply a replacement; the built-in
fallback is an empty 500. A failed stream is closed, not replaced with a second
response. An aborted or upgraded connection receives no HTTP replacement.

Like Effect's other HTTP servers, raw handler Effects run uninterruptibly by
default. Wrap handlers in `Effect.interruptible` to allow disconnect/shutdown to
interrupt them; Effect HTTP router routes are interruptible by default. Deliberately
uninterruptible work may delay shutdown.

Buffered request reads collect copied native chunks directly, without wrapping
them in a Web `Response` to acquire bytes. Unread input pauses at 64 KiB until a
buffered or streaming reader starts. The first buffered read initializes the
shared byte cache in the reader's Effect fiber; subsequent and concurrent reads
reuse it. Buffered reads continue under the caller's
`MaxBodySize` setting. Streaming and multipart consumers retain bounded
pause/resume behavior. A body cannot be consumed both as a stream and as a fresh
buffered read. ArrayBuffer access returns a copy, so callers cannot mutate the
shared cached bytes.

Buffered and empty responses write validated status/headers/cookies and bytes
directly, retaining native backpressure, HEAD lengths and bodyless status rules.
Raw responses, FormData and streams continue to use public Effect Web response
conversion. These paths preserve request-scope cleanup, cancellation and error
mapping. This is not a zero-copy transport or a claim that the complete stack
outperforms Node HTTP.

## Not included yet

Native pub-sub, graceful drain deadlines and backend
comparison benchmarks are separate work. HTTP decorators and module composition
are available separately in [`@effex/http`](../http/README.md).
WebSocket routes are available in [`@effex/messaging-ws`](../messaging-ws/README.md). The adapter
does not select subprotocols or support custom upgrade response headers. It
uses uWS's default 16 KiB message limit and 120-second idle timeout; unread
messages are limited to 64 KiB per connection. Exceeding that buffer closes the
connection, and an outgoing message dropped by uWS fails the writer.
No HTTP service, process policy or default listener is added to Effex core.
