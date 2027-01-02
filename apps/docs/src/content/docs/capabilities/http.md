---
title: HTTP
description: Validate requests, handle uploads, and configure HTTP.
---

HTTP routes use `@efkit/http`, `@efkit/events`, and a host-provided Effect
`HttpServer`. The [first HTTP route](/get-started/first-http/) builds a route
with request validation on Node or Bun.

## Routes and middleware

Decorate a handler with an HTTP method such as `@Get` or `@Post`, then register
it in `@UseHttp({ handlers: [...] })`:

```ts
import { Module } from "@efkit/core";
import { Get, UseHttp } from "@efkit/http";
import { HttpServerResponse } from "effect/http";

@Get("/ping")
class Ping {
  handle() {
    return HttpServerResponse.text("pong");
  }
}

@Module()
@UseHttp({ handlers: [Ping] })
class ApiModule {}
```

The HTTP lifecycle runs `request`, `guard`, `validate`, the handler, `result`,
and `response`. Middleware uses
the same stage mechanism described in [events and middleware](/fundamentals/events/).

## Request payloads

`@Payload` declares which request locations to decode. This example validates
a path parameter, query string, header, and JSON body:

```ts
import { Module } from "@efkit/core";
import { Put, UseHttp, type HttpPayloadContext } from "@efkit/http";
import { Payload } from "@efkit/schema/http";
import { Schema } from "effect";
import { HttpServerResponse } from "effect/http";

const input = {
  path: Schema.Struct({ id: Schema.FiniteFromString }),
  query: Schema.Struct({ notify: Schema.optionalKey(Schema.String) }),
  header: Schema.Struct({ "if-match": Schema.optionalKey(Schema.String) }),
  body: { model: Schema.Struct({ name: Schema.NonEmptyString }), contentType: "application/json" },
};

@Put("/users/:id")
@Payload(input)
class UpdateUser {
  handle(context: HttpPayloadContext<typeof input>) {
    return HttpServerResponse.jsonUnsafe({
      id: context.payload.path.id,
      name: context.payload.body.name,
    });
  }
}

@Module()
@UseHttp({ handlers: [UpdateUser] })
class UsersModule {}
```

Declared locations are decoded before the handler runs; other request bodies
remain unread. For JSON, text and URL-encoded bodies, `body` can also be a
schema without an explicit content type.

## File uploads

Multipart files are streamed from the request with `MultipartUploads` rather
than decoded as an `@Payload` body:

```ts
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { MultipartUploads, Post, UseHttp, type HttpEventContext } from "@efkit/http";
import { LocalFileStorage } from "@efkit/storage";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";

@Post("/upload")
class Upload {
  *handle(context: HttpEventContext) {
    const uploads = yield* serviceKey(MultipartUploads);
    const storage = yield* serviceKey(LocalFileStorage);
    return yield* uploads
      .process({
        parts: context.request.multipartStream,
        storage,
        limits: {
          maxFiles: 5,
          maxFileSize: 10 * 1024 * 1024,
          maxTotalSize: 50 * 1024 * 1024,
          allowedMimeTypes: ["image/jpeg", "image/png"],
        },
      })
      .pipe(
        Effect.map(({ fields, files }) =>
          HttpServerResponse.jsonUnsafe({ fields, count: files.length }),
        ),
      );
  }
}

@Module()
@UseLayer(MultipartUploads)
@UseLayer({
  token: LocalFileStorage,
  *use() {
    return new LocalFileStorage("./uploads");
  },
})
@UseHttp({ handlers: [Upload] })
class UploadModule {}
```

Create `./uploads` beforehand and provide `NodeServices.layer` in the host.
For example, `curl -F 'file=@photo.png' http://127.0.0.1:3000/upload` sends
a file. Keep the directory trusted, enforce appropriate limits, and do not
expose storage keys to clients. `LocalFileStorage` cleans up if processing fails;
custom `FileStorage` implementations must do the same.
`@efkit/http` also re-exports `LocalFileStorage` and `FileStorage`.

## Static files and CORS

Configure these on one `UseHttp` registration for the application:

```ts
import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";

@Module()
@UseHttp(
  { handlers: [] },
  {
    static: { root: "./public", prefix: "/assets", cacheControl: "public, max-age=3600" },
    cors: { allowedOrigins: ["https://app.example.com"], credentials: true },
  },
)
export class AssetsModule {}
```

`public/logo.svg` is served at `/assets/logo.svg`. For a Node host using
uWebSockets.js, provide filesystem, path, and HTTP platform services:

```ts
import { NodeHttpPlatform, NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import * as UwsHttpServer from "@efkit/http-uws";
import { Effect } from "effect";
import { AssetsModule } from "./assets.module.js";

NodeRuntime.runMain(
  createApplication(AssetsModule).pipe(
    Effect.provide([
      NodeServices.layer,
      NodeHttpPlatform.layer,
      UwsHttpServer.layer({ host: "127.0.0.1", port: 3000 }),
    ]),
  ),
);
```

Use a trusted directory: symlinks can point outside it. CORS wraps the HTTP
router and requires explicit non-wildcard origins when credentials are enabled.

## Response headers

Add fixed headers, such as security headers, to every response with the
application's `http` setting, and to one module's routes, endpoints and static
files with its `UseHttp` `headers` option:

```ts
import { createApplication } from "@efkit/app";
import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";

@Module()
@UseHttp({ handlers: [WidgetHandler] }, { headers: { "x-frame-options": "SAMEORIGIN" } })
export class WidgetModule {}

const program = createApplication(AppModule, {
  http: { headers: { "x-content-type-options": "nosniff", "x-frame-options": "DENY" } },
});
```

A response keeps a header it already sets; otherwise its module's headers
apply, then the application's. Imported modules do not inherit a module's
headers. Unrouted responses, such as the built-in 404, get the application's
headers. `@UseUi` takes the same `headers` option for its pages.

## Security

Authentication and authorization are opt-in. The built-in bearer middleware
verifies an RS256 JWT against a trusted local public JWK:

```ts
import { createToken, Module } from "@efkit/core";
import { UseMiddleware } from "@efkit/events";
import { Get, HttpJwtBearerMiddleware, UseHttp, type HttpEventContext } from "@efkit/http";
import { Schema } from "effect";
import { HttpServerResponse } from "effect/http";
import { Jwk } from "effect/jose";
import { readFileSync } from "node:fs";

const Principal = createToken<{ readonly sub: string }>("principal");
const key = Schema.decodeUnknownSync(Jwk.PublicJwk)(
  JSON.parse(readFileSync("./jwt-public.jwk", "utf8")),
);

@Get("/orders")
@UseMiddleware(HttpJwtBearerMiddleware, {
  keys: [key],
  issuer: "https://auth.example.com",
  audience: "https://api.example.com",
  principal: Principal,
})
class ListOrders {
  handle(context: HttpEventContext) {
    return HttpServerResponse.jsonUnsafe({ subject: context.store.get(Principal).sub });
  }
}

@Module()
@UseHttp({ handlers: [ListOrders] })
class OrdersModule {}
```

Supply a trusted RSA public JWK with a unique `kid` and set your issuer and
audience. Invalid credentials return `401`; use a later guard to authorize
the verified subject. Other routes remain public unless protected.

For browser cookie-based requests, register `HttpCsrfMiddleware` globally:

```ts
import { createApplication } from "@efkit/app";
import { HttpCsrfMiddleware, HttpMiddlewareId } from "@efkit/http";

const secret = process.env.CSRF_SECRET;
if (!secret) throw new Error("CSRF_SECRET is required");

const program = createApplication(AppModule, {
  events: {
    middleware: [
      { middleware: HttpCsrfMiddleware, parameters: { secret }, id: HttpMiddlewareId.csrf },
    ],
  },
});
```

Supply the host services and run `program` at the entrypoint. A `GET` or `HEAD`
issues the CSRF cookie; subsequent unsafe methods send the cookie and the token
portion in `x-csrf-token`. The cookie is secure by default; use HTTPS.

`@Sse` provides server-sent events that [UI components can consume with `EventSource`](/ui/sse/).
See the
[HTTP package guide](https://github.com/efkit-ts/efkit/tree/main/packages/http/http)
for streaming and security options.

## Servers and WebSockets

The host supplies an Effect `HttpServer` layer. We encourage the uWebSockets.js
transport on Node, while leaving the server choice to the application:

- **uWebSockets.js on Node:** `layer` from
  [`@efkit/http-uws`](/api/http-uws/), used in the [HTTP tutorial](/get-started/first-http/).
- **Node HTTP:** `NodeHttpServer.layer` from `@effect/platform-node`, shown
  as the [alternative](/get-started/first-http/#use-node-http-instead).
- **Bun HTTP:** `BunHttpServer.layer` from `@effect/platform-bun`, shown in
  the Bun tab of the [HTTP tutorial](/get-started/first-http/).

The uWebSockets.js platform requirements and GitHub-pinned native dependency
are described in the
[package guide](https://github.com/efkit-ts/efkit/tree/main/packages/http/http-uws).
The pnpm 12 default blocks that Git-sourced transitive dependency. The
tutorial shows the project-level opt-in for policies that permit it.

See the [`@efkit/http` reference](/api/http/) and
[schema validation](/capabilities/schemas/).
