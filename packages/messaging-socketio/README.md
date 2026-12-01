# @effex/messaging-socketio

See [the runnable protocol example](../../apps/example-protocols/README.md).

`UseMessaging({ adapter: socketio({ connection, events, namespace?, port? }, token?), handlers })`
registers a `SocketIoAdapter` consumer on the official Socket.IO server. `connection` is a Socket.IO
`Server` instance or a visible class, typed symbol or Effect key.

Messages become `{ eventName, data }`. `@OnMessage(eventName)` handlers receive the
ordinary `MessagingEventContext`. The acknowledgement is `{ ok: true }` after the
complete processing scope, or `{ ok: false }` on failure. This adapter is
consumer-only; use a separate client package for outbound traffic.
The event identity is `messaging:<eventName>`, not a Socket.IO namespace.
Only the registration's configured `handlers` participate in dispatch.

Without `port`, the caller owns the listening server. Effex removes its
connection and per-socket listeners but keeps that server alive. With `port`,
Effex owns listening and closes the server. Active calls are interrupted and
dispatch uses the same readiness and EventBus drain as broker consumers.

Run the real Socket.IO-client proof:

```sh
pnpm exec vitest run packages/messaging-socketio/test
```
