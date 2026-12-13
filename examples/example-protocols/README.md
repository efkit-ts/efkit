# tRPC and Socket.IO

The example provides a Node Effect HTTP server for tRPC and a separate
Socket.IO server. Protocol packages use real tRPC and Socket.IO
implementations.

```sh
pnpm build
pnpm --filter @efkit/example-protocols build
pnpm --filter @efkit/example-protocols start
```

tRPC query on port 3001:

```sh
curl -G http://127.0.0.1:3001/hello --data-urlencode 'input={"name":"Ada"}'
# {"result":{"data":{"greeting":"Hello Ada"}}}
```

Connect an official Socket.IO client to port 3003 and
`emitWithAck("hello", { name: "Ada" })`. The handler logs the message and replies
with `{ ok: true }` after its processing scope finishes. Live client integration
is in `packages/messaging/messaging-socketio/test/live.test.ts`.
The Socket.IO handler uses `@OnMessage("hello")`, which declares
`messaging:hello`. Its registration's `handlers` isolate it from other modules
using the same message name.

`TRPC_PORT` and `SOCKETIO_PORT` override the defaults; both accept `0..65535`, and a
malformed value fails before a listener opens. [main.ts](./src/main.ts) reads both with
`Config`, composes [AppModule](./src/app.ts) from the Socket.IO port and gives the
tRPC port to the HTTP layer it provides. Ctrl+C interrupts the application and releases
all listeners. Generate declarations without listening or mounting documentation UI:

```sh
pnpm --filter @efkit/example-protocols schema
```

The tRPC document is written to `schemas/all/trpc.openapi.json`; the mounted
`/{procedure}` routes are also written to `schemas/all/http.openapi.json`.
