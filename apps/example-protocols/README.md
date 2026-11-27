# tRPC, SOAP and Socket.IO

The example runs three distinct server resources through role-specific
registrations. Handlers demonstrate sync and Promise APIs. Protocol packages
use real tRPC, node-soap and Socket.IO implementations.

```sh
pnpm build
pnpm --filter @effex/example-protocols build
pnpm --filter @effex/example-protocols start
```

tRPC query on port 3001:

```sh
curl -G http://127.0.0.1:3001/hello --data-urlencode 'input={"name":"Ada"}'
# {"result":{"data":{"greeting":"Hello Ada"}}}
```

SOAP WSDL and document/literal call on port 3002:

```sh
curl 'http://127.0.0.1:3002/soap?wsdl'
curl http://127.0.0.1:3002/soap \
  -H 'content-type: text/xml' -H 'SOAPAction: "urn:greeter#Hello"' \
  -d '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><Hello xmlns="urn:greeter"><name>Ada</name></Hello></soap:Body></soap:Envelope>'
```

Connect an official Socket.IO client to port 3003 and
`emitWithAck("hello", { name: "Ada" })`. The handler logs the message and replies
with `{ ok: true }` after its processing scope finishes. Live client integration
is in `packages/messaging-socketio/test/live.test.ts`.
The Socket.IO handler uses `@OnMessage("hello")`, which declares
`messaging:hello`. Its registration's `handlers` isolate it from other modules
using the same message name.

`TRPC_PORT`, `SOAP_PORT` and `SOCKETIO_PORT` override the defaults. Ctrl+C
interrupts the application and releases all listeners. Generate declarations
without listening or mounting documentation UI:

```sh
pnpm --filter @effex/example-protocols schema
```
