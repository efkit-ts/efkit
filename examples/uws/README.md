# uWebSockets.js example

A DI-managed greeting application served through `@effex/http`, Effect HTTP and
`@effex/platform-uws`. Requires Node.js 24+ and pnpm 10.30.3.

From the repository root:

```sh
pnpm install
pnpm example:uws
```

In another terminal:

```sh
curl 'http://127.0.0.1:3000/'
# {"message":"Hello, Effex!"}

curl 'http://127.0.0.1:3000/?name=Ada'
# {"message":"Hello, Ada!"}

curl -I 'http://127.0.0.1:3000/'
# 200, with the GET representation's content-length and no body

curl -i 'http://127.0.0.1:3000/missing'
# 404
```

Set `HOST` to a numeric IPv4/IPv6 address and `PORT` to change the listener:

```sh
HOST=127.0.0.1 PORT=8080 pnpm example:uws
```

`PORT=0` selects an available port; the startup log reports its address.
Press Ctrl+C or send SIGTERM to interrupt the application and release the
listener and request scopes. The pinned Effect Node runner exits with code 130
after either SIGINT or SIGTERM; startup and cleanup failures are reported as
failures. The example does not override the runner's exit policy.

## Composition

- [AppModule](./src/app.ts) composes the greeting feature and HTTP infrastructure.
- [GreetingService](./src/modules/greeting/application/services/greeting.service.ts)
  is an ordinary TypeScript service with no framework dependency.
- [GetGreetingHandler](./src/modules/greeting/presentation/handlers/get-greeting.handlers.ts)
  receives the service through constructor DI. Its `@Get("/")` route is explicitly
  registered with `EventModule`, reusing event dispatch and middleware. It reads
  query parameters directly from `HttpEventContext`.
- [HttpModule](../../packages/http/src/http.module.ts) contributes one execution
  after application readiness. It consumes Effect's abstract `HttpServer`, serves
  the router and stays pending until interrupted. It does not choose a transport.
- The root shares `EventModule` so HTTP can consume its dispatcher without
  implicitly importing or configuring the event capability.
- [The entrypoint](./src/main.ts) calls `NodeRuntime.runMain` and explicitly provides
  `NodeServices.layer` and the uWS HTTP Layer. Effect owns process signals,
  errors and exit policy; the native Layer owns listener cleanup.

This example deliberately has one long-lived execution: Effex currently executes
capability contributions sequentially. The [HTTP capability](../../packages/http/README.md)
provides route decorators without changing core or the application host.
The adapter itself is pure Effect and has no dependency on these Effex
modules. See the [adapter documentation](../../packages/platform-uws/README.md)
for supported behavior and current limitations, including unsupported WebSocket
upgrades.
