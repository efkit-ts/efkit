---
title: WebSockets
description: Run a WebSocket endpoint and connect a client.
---

`@efkit/messaging-ws` mounts a WebSocket upgrade endpoint on an
upgrade-capable host HTTP server. The handler and client below exchange
[CloudEvents](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md) 1.0 frames,
as JSON text, at `/ws`.

## Server

```ts
import { Module } from "@efkit/core";
import { JsonCodec, OnMessage, UseWS, type WsEventContext } from "@efkit/messaging-ws";

@OnMessage("echo")
class Echo {
  handle(context: WsEventContext) {
    return { echoed: context.message };
  }
}

@Module()
@UseWS({ server: { url: "/ws" }, codec: JsonCodec, handlers: [Echo] })
export class AppModule {}
```

On Node, run the application with an HTTP server that supports upgrades,
such as uWebSockets.js:

```ts
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import * as UwsHttpServer from "@efkit/http-uws";
import { Effect } from "effect";
import { AppModule } from "./app.js";

NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provide([NodeServices.layer, UwsHttpServer.layer({ host: "127.0.0.1", port: 3000 })]),
  ),
);
```

In an Efkit project, install the HTTP transport and messaging packages:

```sh
pnpm add @efkit/client @efkit/http @efkit/http-uws @efkit/messaging @efkit/messaging-ws
```

The [HTTP tutorial](/get-started/first-http/) explains uWebSockets.js platform
requirements and pnpm's Git-dependency policy.

## Client

From a browser page that can connect to the server:

```js
const socket = new WebSocket("ws://127.0.0.1:3000/ws");
socket.addEventListener("open", () => {
  socket.send(
    JSON.stringify({
      specversion: "1.0",
      id: crypto.randomUUID(),
      source: "/browser",
      type: "com.efkit.ws.echo",
      time: new Date().toISOString(),
      data: { text: "Ada" },
    }),
  );
});
socket.addEventListener("message", (event) => {
  console.log(JSON.parse(event.data).data);
  socket.close();
});
```

The reply is an envelope too; its `data` is `{"echoed":{"text":"Ada"}}`. The envelope's `type`
selects the handler: it is `<prefix>.ws.<event>`, where `<prefix>` is `com.` followed by the
application's `app.name` (`com.efkit` when it names none), and the handler declares only
`@OnMessage("echo")`. The handler receives the envelope's `data`. `JsonCodec` decodes JSON text and
encodes replies.
Use `wss://` for HTTPS deployments. Validate the upgrade origin and
authenticate it in HTTP middleware or an
upstream proxy; CORS headers do not protect WebSocket handshakes.

For a separate Effect `SocketServer` layer, pass `connection` to `UseWS`.
The [messaging guide](/capabilities/messaging/#socketio) also shows Socket.IO.
