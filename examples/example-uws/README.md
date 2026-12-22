# uWebSockets.js example

A DI-managed greeting application served through `@efkit/http`, Effect HTTP and
`@efkit/http-uws`, with native models from `@efkit/schema`.
Workspace builds require Node.js 24.11+ (24.x) or 26+ and pnpm 12.30.1.

From the repository root:

```sh
pnpm install
pnpm example:uws
```

In another terminal:

```sh
curl 'http://127.0.0.1:3000/greeting/'
# {"message":"Hello, Efkit!"}

curl 'http://127.0.0.1:3000/greeting/?name=Ada'
# {"message":"Hello, Ada!"}

curl 'http://127.0.0.1:3000/greeting/?name=Ada&name=Grace'
# {"message":"Hello, Ada!"}

curl 'http://127.0.0.1:3000/greeting/' \
  -H 'content-type: application/json' \
  -d '{"name":"Grace"}'
# {"message":"Hello, Grace!"}

curl -i 'http://127.0.0.1:3000/greeting/' \
  -H 'content-type: application/json' \
  -d '{"name":42}'
# 400, with an empty body

curl -i 'http://127.0.0.1:3000/greeting/' \
  -H 'content-type: application/json' \
  -d '{"name":""}'
# 400, with an empty body

curl -I 'http://127.0.0.1:3000/greeting/'
# 200, with the GET representation's content-length and no body

curl -i 'http://127.0.0.1:3000/missing'
# 404

curl -N 'http://127.0.0.1:3000/greeting/events'
# One greeting event per second. Press Ctrl+C to disconnect.

curl -X POST 'http://127.0.0.1:3000/people/import' \
  -H 'content-type: text/csv' \
  --data-binary $'name,age\nAda,36\nGrace,45\n'
# {"imported":2}

curl 'http://127.0.0.1:3000/people/export'
# name,age
# Ada,36
# Grace,45

curl -i -X POST 'http://127.0.0.1:3000/people/import' \
  -H 'content-type: application/json' \
  -d '[{"name":"Ada","age":36}]'
# A non-2xx status: the import reads text/csv bodies only
```

Effect HTTP converts native schema errors and malformed JSON into empty `400`
responses. A mismatched body media type is rejected too, but currently produces
`500`: payload middleware raises a `TypeError`.

Set `HOST` to a numeric IPv4/IPv6 address and `PORT` to change the listener:

```sh
HOST=127.0.0.1 PORT=8080 pnpm example:uws
```

`PORT=0` selects an available port; the startup log reports its address. A port outside
`0..65535` fails before the listener opens. [The entrypoint](./src/main.ts) reads both
with [Config](./src/config/http.ts) and gives the decoded options to the uWS layer.
WebSockets share the same listener. `/ws` uses `UseMessaging({ adapter: ws(...) })`;
`/ws-short` proves the `UseWS` shorthand with the same echo handler. For either path:

```js
const socket = new WebSocket("ws://127.0.0.1:3000/ws");
socket.onopen = () =>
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
socket.onmessage = ({ data }) => {
  console.log(JSON.parse(data).data);
  socket.close();
};
```

Press Ctrl+C or send SIGTERM to interrupt the application and release the
listener and request scopes. The pinned Effect Node runner exits with code 130
after either SIGINT or SIGTERM; startup and cleanup failures are reported as
failures.

## Composition

- [AppModule](./src/app.ts) composes the greeting feature, the people
  record routes and the socket module.
- [PeopleModule](./src/modules/people/people.module.ts) registers
  [ImportPeople](./src/modules/people/presentation/handlers/import-people.handlers.ts) and
  [ExportPeople](./src/modules/people/presentation/handlers/export-people.handlers.ts) with
  `@UseLayer(RecordImports)` and `@UseLayer(RecordExports)`. `POST /people/import` streams the
  CSV request body through `imports.csv(context.request, Person)` and returns the number of
  rows it decoded, reading `age` from a string cell; a row the schema rejects fails the
  request. `GET /people/export` returns a fixed two-person list as CSV through
  `exports.csv(rows, PersonRow)`. See [record imports and exports](../../packages/http/http/README.md#record-imports).
- [GreetingService](./src/modules/greeting/application/services/greeting.service.ts)
  is an ordinary TypeScript service with no framework dependency.
- [GetGreetingHandler](./src/modules/greeting/presentation/handlers/get-greeting.handlers.ts)
  reads the service with `yield* serviceKey(GreetingService)`. The compiler binds it
  when Efkit constructs the handler, so the class declares no constructor. Its
  `@Get("/")` route is registered with `EventModule` by `@UseHttp({ handlers })`,
  reusing event dispatch and middleware.
  `@Payload` decodes its query through
  [GreetingQuery](./src/modules/greeting/presentation/models/greeting-query.models.ts).
  `Schema.ArrayEnsure` accepts single/repeated names while preserving the original
  first-value behavior and the `"Efkit"` default when no name is supplied.
- [PostGreetingHandler](./src/modules/greeting/presentation/handlers/post-greeting.handlers.ts)
  reads the same service with `yield* serviceKey(GreetingService)`. It uses `@Post("/")` and an
  explicit JSON body binding to
  [GreetingBody](./src/modules/greeting/presentation/models/greeting-body.models.ts).
  Only nonempty string names reach the handler. Both handlers read typed decoded
  values through `HttpPayloadContext`, not raw request values.
- [GreetingModule](./src/modules/greeting/greeting.module.ts) uses `@UseHttp`
  to register the handlers with the HTTP request lifecycle and share `EventModule`
  with HTTP. Its lazy `UseModule` options mount the routes under `/greeting`.
  `@Payload` is the shorthand for ordinary parameterized `HttpPayloadMiddleware`.
- `@Operation` supplies operation IDs and summaries; `@Response` references
  [GreetingResponse](./src/modules/greeting/presentation/models/greeting-response.models.ts).
  The separate schema CLI reads these declarations without starting the server.
- [HttpModule](../../packages/http/http/src/http.module.ts) contributes one execution
  after application readiness. It consumes Effect's abstract `HttpServer`, serves
  the router and stays pending until interrupted. It does not choose a transport.
- [The entrypoint](./src/main.ts) calls `NodeRuntime.runMain` and explicitly provides
  `NodeServices.layer` and the uWS HTTP Layer. Effect owns process signals,
  errors and exit policy; the native Layer owns listener cleanup.

This example deliberately has one long-lived execution: Efkit currently executes
capability contributions sequentially. The [HTTP capability](../../packages/http/http/README.md)
provides route decorators without changing core or the application host.
The adapter itself is pure Effect and has no dependency on these Efkit
modules. See the [adapter documentation](../../packages/http/http-uws/README.md)
for supported behavior and current limitations.

Generate the HTTP OpenAPI document without opening a listener:

```sh
pnpm --filter @efkit/example-uws build
pnpm --filter @efkit/example-uws schema
```

The document is written to `schemas/all/http.openapi.json`.
