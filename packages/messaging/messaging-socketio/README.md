# @efkit/messaging-socketio

[![npm](https://img.shields.io/npm/v/@efkit/messaging-socketio/alpha)](https://www.npmjs.com/package/@efkit/messaging-socketio)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/messaging/messaging-socketio)

See [the runnable protocol example](../../../examples/example-protocols/README.md).

`UseMessaging({ adapter: socketio({ connection, events, namespace?, port? }, token?), handlers })`
registers a `SocketIoAdapter` consumer on the official Socket.IO server. `connection` is a Socket.IO
`Server` instance or a visible class, typed symbol or Effect key.

Each Socket.IO event becomes a CloudEvents envelope whose `type` is
`<prefix>.messaging.<event>`, `source` is `socketio` and `data` is the event's argument.
`@OnMessage(event)` handlers receive the ordinary `MessagingEventContext`, with the argument as
`message`. The acknowledgement is `{ ok: true }` after the
complete processing scope, or `{ ok: false }` on failure. This adapter is
consumer-only; use a separate client package for outbound traffic.
The event identity is `messaging:<event>`, not a Socket.IO namespace.
Only the registration's configured `handlers` participate in dispatch.

Without `port`, the caller owns the listening server. Efkit removes its
connection and per-socket listeners but keeps that server alive. With `port`,
Efkit owns listening and closes the server. Active calls are interrupted and
dispatch uses the same readiness and EventBus drain as broker consumers.

Run the real Socket.IO-client proof:

```sh
pnpm exec vitest run packages/messaging/messaging-socketio/test
```
