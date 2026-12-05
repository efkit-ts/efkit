# Roadmap

Milestones set the release order. Item numbers are references, and unblocked
work can run in parallel.
The examples are API sketches; imports and unrelated wiring are omitted.
Read [Architecture](./ARCHITECTURE.md) for current behavior and the
[Effect API adoption tracker](./effect-adoption.md#effect-api-table) for
API status. Each item distinguishes APIs already in use from
[approved APIs](./effect-adoption.md#approved) it would adopt.

## Release milestones

1. **Foundation, tooling, and first publish (00-08, 16).** Finish the
   foundation and tooling work, then publish the Efkit packages and CLI.
   The Fumadocs site (16) must be live before the first publish (08).
2. **Prebuilt packages (09-15).** Release each capability or prebuilt module
   when it and its dependencies are ready. Ship the CRUD example (15) once its
   packages are available.
3. **GraphQL gateway (17).** Give the gateway its own release milestone.
   Validate HTTP, gRPC, and GraphQL upstreams using an existing identity
   provider.

## Dependency graph

Arrows point from a prerequisite to the item it unblocks. Only direct
dependencies between roadmap items are shown.

```mermaid
flowchart LR
    subgraph foundation["M1: Foundation and first publish"]
        n00["00 Unified Effect inputs (done)"] --> n03["03 DI lifetimes (done)"]
        n00 --> n05
        n03 --> n05["05 Named ORM connections (done)"]
        n05 --> n06["06 Database scaffolding (done)"]
        n06 --> n08["08 First public release"]
        n01["01 CI and version policy"] --> n08
        n04["04 Event timeout policy (done)"] --> n08
        n07["07 Approved data codecs (done)"] --> n08
        n16["16 Fumadocs site"] --> n08
    end

    subgraph packages["M2: Individual package releases"]
        n09["09 CQRS"]
        n10["10 React renderer"] --> n11["11 Client mailer"]
        n12["12 GraphQL subscriptions"]
        n13["13 REST decorators"] --> n15["15 Named-database CRUD"]
        n14["14 Dynamic OpenAPI endpoint"] --> n15
    end
    n05 --> n15

    subgraph gateway["M3: Gateway"]
        n17["17 GraphQL gateway"]
    end
```

## Milestone 1: Foundation and tooling

### 00. Unified Effect inputs

**Status.** Done.

**Concept.** Every place that accepts something which may need dependencies
takes one shape: a value or a generator. A generator reads its dependencies
with `yield* serviceKey(Token)` or `yield* Key`; there is no `inject` list and
no `useClass`, `useValue`, `useFactory` or `useEffect`. Decorators only
record these inputs; the application runs them.

**Build.** Providers become `UseLayer({ token, use })`, where `use` is a
value, a class or a generator, and module options become
`Module.configure(value | generator)`. Every capability decorator is built
with one core helper, `createDecorator`, so each takes its static part
(handlers, routes, names) and its `LazyOptions<T>` as separate arguments.
Adapter makers keep static options and take DI-driven connections as tokens.
Core drives factory generators itself: each read acquires that provider on
demand, with the existing access and cycle checks, so every missing, hidden
or cyclic dependency fails at bootstrap. Factories run in their owner
module's context. Module options resolve as an Effect at bootstrap; static
inspection resolves values and defers factories that read services. Nothing
is published yet, so each change replaces the old forms in one step. Keep
the dispatch path unchanged and verify the DI and dispatch benchmark gates.

**Effect adoption.** Reuse `Effect`, `Context` and `Scope` (in use) for factory
execution, owner contexts and resource lifetimes.

```ts
@Module()
@UseLayer({ token: Settings, use: { url: "memory:", origins: ["https://a.test"] } })
@UseLayer({
  token: Mailer,
  *use() {
    const settings = yield* serviceKey(Settings);
    return makeMailer(settings);
  },
})
@UseHttp({ handlers: [Orders] }, function* () {
  return { cors: { allowedOrigins: (yield* serviceKey(Settings)).origins } };
})
@UseModule(
  MailModule.configure(function* () {
    return (yield* serviceKey(Settings)).mail;
  }),
)
class AppModule {}
```

### 01. CI and version policy

**Concept.** A pull request proves the workspace builds and runs; a release
tag identifies the exact revision and versions to ship.

**Build.** Pin the workspace toolchain in CI, protect the main branch with
required checks, and use [Changesets](https://changesets.dev/) for
PR-declared release notes, version bumps, and changelogs. Keep the M1
publishable packages and scaffolder in one fixed version group; version M2
packages independently. Review version changes in a Changesets release PR,
then publish from the approved release tag using the protected CI workflow
described in item 08.

**Effect adoption.** None; these are repository and CI policies.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm docs:check
```

### 03. Request and transient DI

**Status.** Done.

**Concept.** Declare lifetime once on the provider; keep `yield* serviceKey(Token)`.
Singleton stays the default. Request providers resolve once per admitted
operation, including non-HTTP work. Nested calls and child dispatches in that
operation share its provider cache; independent operations get their own.
Transient means a fresh instance on every resolution.

**Build.** Keep compile-time dependency and module visibility checks. Resolve
only scoped providers in the active execution, sharing concurrent first
acquisitions and releasing resources at scope close. Reject reads without the
required scope and bootstrap factories that would capture request state.
Disposable transients require a caller-owned Effect scope. Keep the singleton
path unchanged and verify identity, cancellation, and the dispatch benchmark.

**Effect adoption.** Reuse `Scope` for cleanup and `Deferred` to coordinate
concurrent acquisition (both in use).

```ts
@Module()
@UseLayer({ token: OrderWork, use: OrderWork, lifetime: "request" })
@UseLayer({ token: Draft, use: Draft, lifetime: "transient" })
class OrdersModule {}

class Checkout {
  *place() {
    const work = yield* serviceKey(OrderWork);
    yield* (yield* serviceKey(Inventory)).reserve(); // Reads the same OrderWork.
    const first = yield* serviceKey(Draft);
    const second = yield* serviceKey(Draft); // first !== second
  }
}
```

### 04. Event execution timeout policy

**Status.** Done.

**Concept.** A handler can opt in to one execution budget for its middleware
and work. A caller or child event can shorten the remaining budget without
extending it. An application can set one ceiling for every event execution with
`events.timeout`. Adapters keep their own connection, idle, and stream timeouts.

**Build.** Have `EventBus` apply the deadline around the compiled event
lifecycle so normal, prepared, and nested dispatch all honor it. On expiry,
request interruption, wait for scoped cleanup, and report a distinct timeout
failure through the existing error path. Raw Promise work only stops if it
supports cancellation. Keep dispatch without a budget on its existing path.
Verify nested budgets, cleanup on expiry, and the dispatch benchmark gate.

**Effect adoption.** Reuse `Effect.timeout`, `Duration`, and `Scope` (in use)
for interruption, duration inputs, and cleanup.

```ts
@On("orders:rebuild", { timeout: "2 seconds" })
class RebuildOrders {
  handle() {
    return rebuildOrders();
  }
}

function* rebuildSoon(bus: EventBus) {
  return yield* bus.dispatchEffect("orders:rebuild", { timeout: "1 second" });
}
```

### 05. Named ORM connections, TypeORM and Drizzle

**Status.** Done.

**Concept.** One pool or connection per `(ORM, name)` for the application;
one manager or session per execution where the ORM needs it. Repositories
come from a connection's manager: `repository(Person)` uses the default
connection and `repository(Person, manager)` another one. Transactions stay explicit and
use each ORM's own API; MikroORM's own context lets nested services join.

**Build.** TypeORM and Drizzle packages own only each named connection's
lifetime and inject the ORM's own object; each ORM keeps its own query,
repository and transaction API. Add names to
[MikroORM](../packages/mikro-orm/README.md) too. The default connection is
named `"default"`, and the name can be omitted: `UseMikroOrm(options)` and
`repository(Person)` use it. Reject duplicate or unknown names. TypeORM's
host supplies its `DataSource` and initializes `reflect-metadata` if required;
Efkit-built libraries must not initialize or require it for their own
execution. Verify both adapters, two named connections of one ORM, rollback,
and cleanup on acquisition failure.

`repository(entity, manager?)` is a shorthand for
`(yield* manager).getRepository(entity)`, and `entityManager(name?)` for the
named connection's `EntityManager`. Neither registers anything. The
repository's type comes from the entity's `repository` option, so
`yield* repository(Person)` returns `PersonRepository`. Omitting the manager
uses the default connection, the same object as `serviceKey(EntityManager)`.
Entities come from each ORM's `entities` option.

A key read needs the module's Effect context. It works in lifecycle hooks,
under `app.provide`, and inside handler dispatch for keys the handler's module
can see.

**Effect adoption.** Reuse `Context` (in use) for connection keys, and
`Scope` and `Effect.acquireRelease` (in use) for owned pools and sessions.
Acquire the Drizzle connection in a `use` factory with
`Effect.acquireRelease`.

```ts
@Module()
@UseMikroOrm(peopleOptions, { name: "people" })
@UseMikroOrm(auditOptions, { name: "audit" })
class DatabaseModule {}

class People {
  *named(name: string) {
    const people = yield* repository(Person, "people"); // PersonRepository
    return people.findOne({ name });
  }
}

@Module()
@UseLayer(People)
class PeopleModule {}

@Module()
@UseModule(DatabaseModule, { shared: true })
@UseModule(PeopleModule)
class AppModule {}
```

### 06. Database choice in the scaffolder

**Status.** Done.

**Concept.** Pick MikroORM, TypeORM, or Drizzle, then select an existing
connection or create a named one. Supply those choices as flags or answer
questions in the terminal.

**Build.** Compose [`efkit module:add`](../apps/efkit/README.md#moduleadd) with
[`createChainHandler`](../packages/events/src/events/create-chain-handler.ts):
resolve the module options, resolve the database choices, then write the
scaffold. The database step validates supplied flags and uses the existing CLI
prompter for missing choices: ask for the ORM (or no database), then offer
existing connections or ask for a new name. Non-interactive runs with neither
database flag keep the existing no-database behavior; a partial choice names
the missing flag and fails. Cancelling a prompt stops before any file writes.
The final step generates dependencies, environment placeholders, a starter
schema, and a repository bound to the selected connection. Smoke-test the
generated project against each driver.

**Effect adoption.** Reuse `Prompt` and `Terminal` for interactive choices and
`ChildProcessSpawner` for scoped installs (all in use). `CommandLine`
(in use) formats commands for display; execute with structured arguments.

```ts
const ModuleAddHandler = createChainHandler(
  ResolveModuleOptions,
  ResolveDatabaseOptions,
  ScaffoldModule,
);
Command({ command: "module:add" })(ModuleAddHandler);
Payload(moduleAddFields)(ModuleAddHandler);

@Module()
@UseLayer(ResolveModuleOptions)
@UseLayer(ResolveDatabaseOptions)
@UseLayer(ScaffoldModule)
@UseCli({ handlers: [ModuleAddHandler] })
class ModuleAddModule {}
```

```sh
efkit module:add --name people --capability http # Prompts for database choices in a terminal.
efkit module:add --name people --capability http --database mikro-orm --connection people
```

### 07. Approved data codecs

**Status.** Done.

**Concept.** Use Effect's codecs at actual file and wire boundaries, starting
with typed CSV import that can read rows incrementally.

**Build.** Feed file bytes through a codec and schema before handing values to
the feature. Adopt the other formats in the tools or features that need them.

**Effect adoption.** `Csv`, `JsonArray`, `Ndjson`, and `Xml` for import/export;
`Tar` and `Zip` for archives; `Ini`, `Json5`, `Jsonc`, and `Toml` for config
files; `Base64`, `Base64Url`, `Hex`, `EncodingError`, and `SchemaBinary` for
wire encoding. All are approved; reuse `Stream` and `Schema` (in use). `Csv`,
`Ndjson` and `JsonArray` are in use for HTTP record import and export.

```ts
const rows = csvBytes.pipe(
  Stream.pipeThroughChannel(Csv.decodeSchema(PersonRow)({ headers: true })),
);
```

### 08. First public release

**Concept.** Publish the Efkit foundation packages and CLI from one versioned
revision when the foundation and tooling items are complete and the docs site
is live.

**Build.** Pack and smoke-test packages in a fresh project under the new name.
Build, deploy, and verify the docs site from the same tag before publishing
public packages in dependency order through a protected registry job. Record
the versions and changelog in the tagged revision. Reuse this pipeline for
individual milestone 2 packages.

**Effect adoption.** None; publication and deployment are CI responsibilities.

```text
Approved release tag -> pack -> install smoke test -> deploy and verify docs -> publish
```

### 16. Fumadocs documentation site

**Concept.** A searchable docs app pairs versioned guides and runnable
examples with generated API references.

**Build.** Start with existing guides and examples. Use
[Fumadocs](https://www.fumadocs.dev) for navigation and generate API artifacts
in CI with `@efkit/schema-cli`. Add guides and artifacts for individual
packages as they are released.

**Effect adoption.** Reuse `Yaml` (in use) when generating YAML artifacts.
The site needs no new Effect API.

```text
Guides (MDX) + example READMEs + schema:generate output
  -> Fumadocs build -> versioned docs
```

## Milestone 2: Packages and examples

### 09. CQRS

**Concept.** Decorate a handler class with `@OnCqrs(PayloadSchema)` for either
a read or a write. The call site chooses the handler and receives its typed
result through one dispatch API. Local events that target one handler can
already dispatch directly through `EventBus`.

**Build.** Define `LocalEventLifecycle` in `@efkit/events` with one before
stage, `validate`, and no after stages. `@OnCqrs` composes `@On`,
`BasePayload`, and middleware that parses the payload schema at `validate`.
`UseCqrs` wraps `UseEvents` and selects `LocalEventLifecycle` automatically.
Dispatch through `EventBus`; the concrete `handle` method receives the decoded
payload and supplies the typed result.

**Effect adoption.** Reuse `Schema` (in use) through `parsePayload` to decode
input before invoking the handler.

```ts
abstract class CqrsHandler<S extends Schema.Constraint, R = unknown> {
  abstract handle(context: CqrsContext<S>): InvocationResult<R>;
}

const PlaceOrderPayload = Schema.Struct({ sku: Schema.String });
const FindOrderPayload = Schema.Struct({ id: Schema.String });

@OnCqrs(PlaceOrderPayload)
class PlaceOrder extends CqrsHandler<typeof PlaceOrderPayload> {
  override handle({ payload }: CqrsContext<typeof PlaceOrderPayload>) {
    return orders.place(payload);
  }
}

@OnCqrs(FindOrderPayload)
class FindOrder extends CqrsHandler<typeof FindOrderPayload> {
  override handle({ payload }: CqrsContext<typeof FindOrderPayload>) {
    return orders.find(payload.id);
  }
}

@Module()
@UseCqrs({ handlers: [PlaceOrder, FindOrder] })
class OrderOperationsModule {}

class Checkout {
  *placeAndRead(sku: string) {
    const cqrs = yield* serviceKey(Cqrs);
    const { id } = yield* cqrs.dispatch(PlaceOrder, { sku });
    return yield* cqrs.dispatch(FindOrder, { id });
  }
}
```

### 10. React renderer

**Concept.** `ReactRenderer` renders trusted React components for HTTP or
email. Plain rendering is the default; `UseReactRenderer` is optional and
enables HTML sanitization inside `render`.

**Build.** Register the plain service with `UseLayer(ReactRenderer)` or use
the renderer supplied by a prebuilt module. To sanitize, use
`UseReactRenderer` instead of the plain binding. It accepts render and
sanitizer options as `LazyOptions` (a value or a generator), resolved when
the layer is acquired in the declaring module's DI scope. Use React's server
renderer for HTTP and support [React Email's `render`](https://react.email/docs/utilities/render)
for email templates. Await the rendered output before applying any configured
DOMPurify policy. React still escapes JSX text in plain mode; pass only trusted
raw HTML in that mode. Test email-template output, plain rendering, and
sanitization.

**Effect adoption.** Reuse `Layer` through `UseLayer` (in use) for both
renderer bindings.

```tsx
class CommentView {
  *html(comment: CommentData) {
    const renderer = yield* serviceKey(ReactRenderer);
    return renderer.render(<Comment bodyHtml={comment.body} />);
  }
}

@Module()
@UseLayer(ViewSettings)
@UseReactRenderer(function* () {
  const settings = yield* serviceKey(ViewSettings);
  return {
    render: { identifierPrefix: settings.identifierPrefix },
    sanitize: { ALLOWED_TAGS: settings.allowedHtmlTags },
  };
})
@UseLayer(CommentView)
class ViewsModule {}
```

### 11. Client mailer

**Concept.** `client-mailer` sends email using [Nodemailer](https://nodemailer.com/smtp).
Create a draft from a template and its typed data, then send it with `to`,
`cc`, and `bcc`. The result reports which recipients the SMTP server accepted
or rejected.

**Build.** `UseMailer` wraps [`UseClient`](../packages/client/README.md) for
adapter registration and middleware. Its `renderer` option selects an injected
template engine, starting with the [React renderer](#10-react-renderer).
`draft` holds the subject, template, and data. When `send` runs, render the body
and pass the message and recipients to the client. Keep one Nodemailer
transporter per adapter and close owned pools at shutdown. Test recipient
forwarding, rendering failures before SMTP, and SMTP rejections.

**Effect adoption.** Reuse `Effect.tryPromise` for `sendMail` and `Scope` for
transporter cleanup (both in use).

```ts
const mailAdapter = smtpMailer(function* () {
  const settings = yield* serviceKey(MailSettings);
  return { transport: settings.smtp, defaults: { from: settings.from } };
});

const orderConfirmation = {
  subject: "Order confirmed",
  component: OrderConfirmedEmail,
};

class OrderMailer {
  *confirm(order: OrderData, { to, cc, bcc }: MailRecipients) {
    const email = yield* serviceKey(EmailDelivery);
    return yield* email.draft(orderConfirmation, { order }).send({ to, cc, bcc });
  }
}

@Module()
@UseLayer(MailSettings)
@UseLayer(ReactRenderer)
@UseMailer({
  token: EmailDelivery,
  adapter: mailAdapter,
  renderer: ReactRenderer,
  middleware: [DeliveryAudit],
})
@UseLayer(OrderMailer)
class DeliveryModule {}
```

### 12. GraphQL subscriptions

**Concept.** One GraphQL operation opens an authorized stream of typed
results. The host chooses SSE or WebSocket without changing the handler.

**Build.** Extend [GraphQL declarations](../packages/graphql/README.md) and
SDL generation with subscription fields. Start with GraphQL-over-SSE on
the existing [HTTP SSE streaming layer](../packages/http/src/middleware/sse.ts).
For WebSocket, reuse [messaging-ws](../packages/messaging-ws/README.md) for
upgrade, socket I/O, and cleanup, with `graphql-transport-ws` protocol
handling in the GraphQL adapter. Authorize before opening a stream, validate
each result, and release it on completion, cancellation, or disconnect.
Use short database units of work rather than a transaction across the stream.

**Effect adoption.** Reuse `Stream`, `Scope`, and `Schema` for results and
cleanup, plus `Sse` and `Socket` through the existing transports (all in use).

```ts
@Subscription(JobUpdate, { name: "jobUpdated" })
class JobUpdates {
  *handle(context: JobSubscriptionContext) {
    const jobs = yield* serviceKey(Jobs);
    return jobs.watch(context.viewer.id);
  }
}

@Module()
@UseGraphql({
  adapter: yoga({ subscriptionTransport: "sse" }),
  handlers: [GetJob, JobUpdates],
})
class JobsModule {}
```

### 13. REST resource decorators

**Concept.** Pass an Effect schema and collection name directly to a CRUD
decorator. They define the route, operation ID, and response shape. The app
supplies the handler logic.

**Build.** Follow the naming and pagination patterns in
`.references/vermi-main/packages/protocol/restapi`. Compose route decorators
like `Get` from [`@efkit/http`](../packages/http/README.md) with `Payload` and
`Response` from `@efkit/schema/http`. Register handlers with `UseHttp` to reuse
routing, the HTTP lifecycle, and middleware. Headless OpenAPI reads the same
declarations. A typed interface checks the handler's path inputs and result.

**Effect adoption.** Reuse `Schema` (in use) through HTTP payload validation
and response serialization.

```ts
const Person = Schema.Struct({ id: Schema.String, name: Schema.String });

@ReadOne(Person, "people") // GET /people/{id}; describes a Person response.
class GetPerson implements ReadOneResourceHandler<typeof Person> {
  *handle({ payload }: ReadOneContext<typeof Person>) {
    const people = yield* serviceKey(PeopleService);
    return yield* people.read(payload.path.id);
  }
}

@Module()
@UseHttp({ handlers: [GetPerson] })
class PeopleModule {}
```

### 14. Dynamic OpenAPI endpoint

**Concept.** An ordinary HTTP handler serves OpenAPI JSON generated from the
application's route declarations. Generate on a cache miss and reuse the
serialized document on later requests.

**Build.** Expose the existing `@efkit/schema-cli` OpenAPI generator through a
programmatic entrypoint shared by the CLI and the handler. Generate from the
application's composition snapshot and cache successful JSON in memory per
application and selected module. Register the endpoint with `UseHttp`. Test
CLI and HTTP parity for the same declarations, and reuse on repeat requests.

**Effect adoption.** Reuse `PersistedCache` through `@efkit/cache` and serve
the result with `HttpServerResponse` (both in use).

```ts
@Get("/openapi.json")
class OpenApiHandler {
  *handle() {
    const documents = yield* serviceKey(OpenApiDocuments);
    const json = yield* documents.get("people");
    return HttpServerResponse.text(json, { contentType: "application/json" });
  }
}

@Module()
@UseLayer(OpenApiDocuments)
@UseHttp({ handlers: [OpenApiHandler] })
class ApiSpecModule {}
```

### 15. Named-database CRUD example

**Concept.** An HTTP app uses separate SQLite databases for people and audit
records, with CRUD routes and a generated OpenAPI document.

**Build.** Use named ORM connections and REST decorators. Expose the cached
OpenAPI document at `/openapi.json`. Show a successful write and a failed
nested write rolling back on the same connection; verify that the separate
audit database is not part of that transaction.

**Effect adoption.** Reuse the ORM's `Scope` and HTTP `Schema` integration
(in use).

```sh
curl -X POST http://localhost:3000/people --json '{"name":"Ada"}'
curl http://localhost:3000/people
curl http://localhost:3000/openapi.json
```

## Milestone 3: Gateway

### 17. GraphQL API gateway

**Concept.** An opt-in module exposes selected HTTP, unary gRPC, and upstream
GraphQL operations through one GraphQL endpoint. The gateway verifies JWTs
from an existing identity provider and authorizes each operation before
delegating it.

**Build.** Follow `.references/graphql-gateway`: compose named sources from
OpenAPI, proto, and GraphQL SDL files. Select operations with `include` using
their upstream IDs before applying prefixes. Keep schema artifacts separate
from runtime endpoints so the gateway can start before its backends register.
Evaluate GraphQL Mesh Compose and Hive Gateway, reject unknown operations
and name collisions at composition, and mask internal errors.

Provide inline `sources` or select a database-backed source `adapter`. Load
the database sources when the gateway acquires its schema, before serving
requests. Validate the complete source snapshot before publishing it. Every
source has a unique `clientId`; the gateway's private database stores the API
key verifier for that ID, separate from the source settings. `UseRbac` looks
up credentials through `databaseAdapter`. When the database also holds source
definitions and the allowlist, share its adapter token with the gateway.
Use a separate `cacheAdapter` for expiring RBAC policy snapshots.

For each gRPC source, choose `fieldNullability: "required" | "optional"`.
Apply it to generated GraphQL fields and arguments during composition:
`"required"` makes them non-null (`!`), and `"optional"` makes them
nullable. Keep protobuf validation unchanged and reject schema shapes
that cannot represent the selected policy. Verify both modes in the SDL.

**Authentication and authorization.**

1. **Verify the caller.** HTTP and GraphQL read the bearer JWT from the
   `Authorization` header; gRPC reads it from `authorization` metadata.
   Both feed one verifier that checks the signature, issuer, audience, and
   expiry, then normalizes the verified subject, roles, and scopes. Forward
   a bearer token only to a configured backend for which it is valid.
2. **Refresh backend policies.** `GraphqlGatewayBackend` checks in before
   readiness with its name, `clientId`, and declared `@Rbac` policies. It
   presents its API key in a request header, separate from the policy body.
   The gateway checks that the ID belongs to the configured source and verifies
   the key against the private database record. `UseRbac` saves the policy
   snapshot with a TTL, and the backend refreshes it before expiry. The gateway
   alone creates or updates source settings and the allowlist.
3. **Authorize each delegated operation.** Look up the policy by backend name
   and upstream operation ID, not the GraphQL alias. Match an allowed role and
   any required permissions using the verified claims and configured scope
   mapping. Require both current admission and a live policy snapshot.
   Deny revoked sources, missing or expired policies, cache failures, and
   failed checks before calling a backend.

Verify that inline and database-backed sources compose the same schema and
that a failed source load prevents serving. Cover authenticated refresh,
expiry, revocation before expiry, a client ID bound to another source, a
mismatched key, and a query combining allowed and denied fields.

**Effect adoption.** Reuse `HttpRouter` for serving, `Scope` for the adapter
lifetime, `HttpClient` for backend check-ins, and `Jwt`, `Jwks`, and
`Schema` for verifying and decoding claims. Use `Persistence` and `Duration`
through the [Redis cache adapter](../packages/cache-redis/README.md) for
expiring snapshots (all in use). `ProtobufReader` and `ProtobufWriter`
(approved) are for low-level wire work only if `ProtobufMessage` cannot cover it.

```ts
const sourceStore = mongoGatewaySources({ connection: GatewayMongo });

@Module()
@UseLayer(sourceStore.provider)
@UseRbac({
  databaseAdapter: sourceStore.token,
  cacheAdapter: redis(RbacRedis),
  registrationTtl: "90 seconds",
})
@UseModule(
  GraphqlGatewayModule.configure({
    path: "/graphql",
    authentication: gatewayJwtPolicy,
    sources: [
      {
        name: "catalog",
        clientId: "catalog-rbac",
        kind: "openapi",
        spec: "./catalog.json",
        endpoint: catalogUrl,
        prefix: "Catalog",
        include: ["listProducts"],
      },
      {
        name: "shipping",
        clientId: "shipping-rbac",
        kind: "grpc",
        spec: "./shipping.proto",
        endpoint: shippingAddress,
        prefix: "Shipping",
        include: ["shipping.v1.Shipments/GetStatus"],
        fieldNullability: "required",
      },
      {
        name: "accounts",
        clientId: "accounts-rbac",
        kind: "graphql",
        spec: "./accounts.graphql",
        endpoint: accountsUrl,
        prefix: "Accounts",
        include: ["Query.account"],
      },
    ],
  }),
)
class GatewayModule {}
```

For database-backed sources, use the same adapter for source settings and
credential lookup instead of passing the inline array:

```ts
@Module()
@UseLayer(sourceStore.provider)
@UseRbac({
  databaseAdapter: sourceStore.token,
  cacheAdapter: redis(RbacRedis),
  registrationTtl: "90 seconds",
})
@UseModule(
  GraphqlGatewayModule.configure({
    path: "/graphql",
    authentication: gatewayJwtPolicy,
    adapter: sourceStore.token,
  }),
)
class DatabaseGatewayModule {}
```

```ts
@Get("/products")
@Operation({ operationId: "listProducts" })
@Rbac({ roles: ["admin", "operator"], permission: ["catalog:products:read"] })
class ListProducts {
  handle() {
    return catalog.listProducts();
  }
}

const catalogHandlers = [ListProducts];

@Module()
@UseHttp({ handlers: catalogHandlers })
@UseModule(
  GraphqlGatewayBackend.configure({
    name: "catalog",
    clientId: "catalog-rbac",
    apiKey: backendSettings.gatewayApiKey,
    gatewayEndpoint,
    refreshInterval: "30 seconds",
    handlers: catalogHandlers,
  }),
)
class CatalogModule {}
```
