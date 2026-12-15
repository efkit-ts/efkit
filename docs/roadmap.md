# Roadmap

> For maintainers and agents. Kind: roadmap.

Milestones set the release order. Item numbers are references, and unblocked
work can run in parallel. An item is removed when it ships.
The examples are API sketches; imports and unrelated wiring are omitted.
Read [Architecture](./architecture.md) for current behavior and the
[Effect API adoption tracker](./effect-adoption.md#effect-api-table) for
API status. Each item distinguishes APIs already in use from
[approved APIs](./effect-adoption.md#approved) it would adopt.

Issue [#70](https://github.com/efkit-ts/efkit/issues/70) mirrors this file.
Update the issue whenever this file changes.

## Release milestones

5. **Gateway, personalization, UI and JSON-RPC (17, 33-35).** Release the
   GraphQL gateway, the personalization module, the Efkit UI foundation and
   the JSON-RPC protocol with its OpenRPC document. Validate HTTP, gRPC, and
   GraphQL upstreams using an existing identity provider.

6. **Cloud platforms (26-29).** Release the serverless integrations for
   Azure, Web Fetch hosts, AWS, and Google Cloud on one trigger mapping.

## Dependency graph

Arrows point from a prerequisite to the item it unblocks. Only direct
dependencies between roadmap items are shown.

```mermaid
flowchart LR
    subgraph gateway["M5: Gateway, personalization, UI and JSON-RPC"]
        n17["17 GraphQL gateway"]
        n33["33 Personalization"]
        n34["34 Efkit UI"]
        n35["35 JSON-RPC and OpenRPC"]
    end

    subgraph platforms["M6: Cloud platforms"]
        n26["26 Azure Functions platform"]
        n27["27 Web Fetch hosts"]
        n28["28 AWS Lambda platform"]
        n29["29 Google Cloud platforms"]
    end

```

## Milestone 5: Gateway, personalization, UI and JSON-RPC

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
through the [Redis cache adapter](../packages/resilience/cache-redis/README.md) for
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

### 33. Personalization

**Concept.** `@efkit/personalization` stores and resolves personalized
settings. A hierarchy is a tree of scopes kept in the database, such as
`global`, `region`, `org` and `user`; the application names its scopes and
resolves who the current subject is at each one. A template describes a
setting with a JSON Schema. A setting is a values instance of a template, or
a group that organizes settings, and a setting item is one value at a JSON
Pointer. Resolving returns every setting that applies to a scope and its
ancestors, each with the scope and entity it came from. REST, GraphQL and
gRPC expose the same services.

**Build.** Follow the spec, [#95](https://github.com/efkit-ts/efkit/issues/95).

The module owns the domain, the validation, the resolution and the UI
description. The application supplies persistence: repository contracts
cover the five records, group traversal, applicable-setting lookup,
pagination, filtering and transactions, and a MikroORM adapter implements
them. The module never imports an entity or an `EntityManager`.

- **Hierarchies and scopes.** Both are database records, not decorator
  options. A scope belongs to one hierarchy and has at most one parent, from
  the same hierarchy. A hierarchy has no cycles, and ancestors are derived
  from the parent pointers.
- **Resolution.** `GET /personalization/{scope}/{entityId}` names a scope
  and the entity to resolve. The module walks that scope's ancestors in every
  hierarchy that has it, unless the request sets `hierarchy=false`, which
  returns only the named scope. The ancestors' identifiers come from trusted
  context, the `EventContext` and application services, never from the
  client, and whether a caller may read an entity is the application's
  authorization. The module returns the applicable settings with their origin
  and does not merge them.
- **Validation.** A template's JSON Schema becomes a validating schema, and
  the reconstructed complete value is validated when a values setting is
  created and when an item is set, replaced or migrated.
- **Versioning.** Each template has a version, and each values setting
  records the version it was validated against. A compatible change
  reconciles the stored values. An incompatible one needs a migration the
  application registers, which runs when the setting is next accessed. A
  failed migration keeps the stored values.
- **Groups.** A second tree, independent of the scope hierarchy. A cycle is
  rejected, and so is deleting a group that still has children.
- **UI description.** A framework-independent description built from the
  template schema, the template's `ui` metadata, the group tree and the
  stored values. A `component` is a renderer key the frontend maps.
- **Presets and saves.** Templates, settings, groups, hierarchies and scopes
  are presets the application defines through the domain services. Over a
  transport a client reads and saves setting items only: `PUT` on the
  `name=` request replaces one setting's items after validation. A save is
  refused unless the registration names the scope in `selfService` and the
  path's entity is the event's `actor.id`, or an application guard stored the
  scope in the lifecycle store and the path's entity is the caller's own
  identifier at that scope. The module declares `PersonalizationLifecycle`
  for handlers that run inside the selected transport's route, as
  `@efkit/upload` runs a storage handler inside its HTTP route. Its child
  context shares the store of the request, so a guard reads the principal as
  any handler does. It keeps its two guards in order:
  `guard` is permission, where it checks a save and an application's guard
  hooks once for every transport, and `validate` is the schema validation of
  the saved value. An application grants a scope by role with its own guard
  middleware, as `HttpJwtBearerMiddleware` stores a principal.

```ts
@Module()
@UsePersonalization({
  adapter: mikroOrmAdapter,
  interface: "rest", // or "graphql" or "grpc"
  migrations: {
    subscribe_newsletter: { 1: (old) => ({ enabled: old, frequency: "weekly" }) },
  },
})
class PersonalizationModule {}
```

`GET /personalization/user/user-123` answers with the settings of `user`,
`department`, `org`, `region` and `global`. `GET /personalization/global`
answers with the root of every hierarchy. `?hierarchy=false` returns only the
named scope, for a form where a user edits their own settings. With it,
`group=<name>` narrows the answer to a group and its subgroups, and
`name=<template code>` to one setting and its nested paths. The two are
rejected together and without `hierarchy=false`. GraphQL and gRPC take the
same scope and entity as arguments.

Test hierarchy traversal and the independence of two hierarchies; each
integrity constraint; resolution over both routes, with ancestors from
trusted context, `hierarchy=false` returning the named scope alone, the two
filters and what they reject, and each setting's origin kept; validation of the reconstructed value; a refused save, a self-service save and a granted
save; reconciliation, a registered migration and a failed migration; group cycles
and deletion with children; the UI description; and equal results over the
three transports.

**Effect adoption.** Reuse `Effect`, `Schema`, `JsonSchema`,
`SchemaRepresentation` and `JsonPointer` (all in use).

### 34. Efkit UI

**Concept.** A module is a layout or a page, not a component. `@Layout` and
`@Page` pair a module with one framework-agnostic component and the module
declares its route, its dependencies and its server-side `load()`. Components
stay native to the renderer (React, Vue or Ripple) and reach the module's
services through Effect hooks. `@UseUi`, applied once to the root module,
registers every page with one `@UseHttp`, so one Efkit application serves the
API and the frontend.

Packages live in `packages/ui/*`: `@efkit/ui-platform` holds the decorators,
the route tree and the page pipeline, and one renderer package sits beside it
for each framework. Ripple is the first renderer
(`@efkit/ui-platform-ripple`); the documentation navigation entry is "UI".

**Build.** Follow the spec, [#114](https://github.com/efkit-ts/efkit/issues/114)
and [the plan](./plans/34-efkit-ui.md). The Ripple proof of concept in
`packages/ui` passes the spec's gates 1 to 5 with thirty tests: module
visibility per page and layout, nested layouts and parent paths, the `load()`
chain for SSR, queries, server functions and their cleanup, concurrent request
isolation, and API handlers beside pages. `@efkit/vite` (gate 6), page
discovery by path and `runMain` are the open steps.

- **Layouts and pages.** `@Layout(Component, { parent })` nests layouts.
  `@Page(Component, { path, layout })` or `@Page(Component, "/path")` mounts a
  page. A page can name a `parent` page, and its path is relative to that
  parent's, so a parent page's `load()` supplies the section's shared data.
  Both are modules: they take `@UseLayer` and `@UseModule`, and `@Page`
  registers no HTTP. A page's `load()` reads through the page's own
  container view, which Efkit binds when it constructs the module.
- **`load()`.** An optional generator method on a page module implementing
  `UiPageModule<Data>`. It runs on the server and returns the page data for
  SSR or a server component, with suspense built in. It serves the role of the
  server data function that Remix, TanStack Start and Next.js export, as a class
  method; its result is serialized into the SSR payload for hydration.
- **Dependencies.** A layout or page module takes `@UseLayer` and `@UseModule`
  like any module; its component reads them through hooks.
- **Components.** The module declares the page; the component inside it is
  native to the framework and does not find its module. `useEffectQuery` runs
  a browser-side query in the page's environment. `useEffectCallback` with
  `"use server"` runs the Effect on the server; it follows Waku's server
  functions.
- **Composition.** `@UseUi({ path, pages })` on the root `@Module()` imports
  the pages and registers each with one `@Get` handler through a single
  `UseHttp`, so HTTP keeps its 404 and error semantics. `pages` is an array
  of page modules, or a string once the Vite plugin discovers them.
- **Runtime.** The component runtime is a host service, not a module: the
  server entry provides `RippleUiPlatform.layer` beside the HTTP server's
  layer, and `@UseUi` reads it as `UseHttp` reads `HttpServer`. The runtime
  renders the page and serves its server functions through the platform's
  route, each in the environment of the page the browser names.
- **Vite.** `@efkit/vite` is the Vite plugin; it runs beside the framework's
  own plugin.
- **Running.** The UI runs as `createApplication` does. The main API is
  `{Node|Bun}Platform.runMain`, built on `Runtime`, with the application
  provided the framework's platform layer (`ReactPlatform.layer`,
  `VuePlatform.layer` or `RipplePlatform.layer`). `ReactRuntime.runMain`,
  `VueRuntime.runMain` and `RippleRuntime.runMain` are shorthand utilities
  over it. The platform layer's contents are not concluded.

```ts
@Layout(AppLayout)
class AppLayoutModule {}

@Layout(AdminLayout, { parent: AppLayoutModule })
class AdminLayoutModule {}

@Page(DashboardPage, { path: "/dashboard", layout: AdminLayoutModule })
@UseLayer(DashboardLayer)
class DashboardPageModule implements UiPageModule<Data> {
  *load() {
    // Server-side query for SSR or a server component; returns Data
  }
}

@Page(UserLayout, "/users")
class UserLayoutModule {
  *load() {
    // Shared user-section data
  }
}

@Page(UserDetail, { path: "/:id", parent: UserLayoutModule })
class UserDetailModule {
  *load() {
    // User-specific data
  }
}

@Module()
@UseHttp({ server: { url: "/api" }, handlers: [...ApiHandlers] })
class UserApiModule {}

@Module()
@UseModule(UserApiModule)
@UseUi({ path: "/", pages: [DashboardPageModule, UserLayoutModule, UserDetailModule] })
class AppModule {}
```

Components are framework-agnostic; React is a conceptual example. With
Ripple the query is `trackAsync(useEffectQuery(...))` inside an `@try` block,
and a server function is a `module server` export instead of `"use server"`:

```tsx
function DashboardPage() {
  const data = useEffectQuery(function* () {
    // Browser-side query
    const dashboard = yield* DashboardService;
    return yield* dashboard.get();
  });

  const refresh = useEffectCallback(function* () {
    "use server"; // Calls a server-side action

    const dashboard = yield* DashboardService;
    return yield* dashboard.refresh();
  });

  return <DashboardView data={data} onRefresh={refresh} />;
}
```

Entry points:

```ts
// vite.config.ts
export default defineConfig({ plugins: [efkit(), react()] });

// main.ts
const app = createApplication(AppModule);

NodePlatform.runMain(app.pipe(Effect.provide(ReactPlatform.layer)));

// Shorthand utility
ReactRuntime.runMain(createApplication(AppModule));

const ReactPlatform = Layer.mergeAll(ReactRenderer.layer, ReactSSR.layer, ReactDevServer.layer);
```

**Effect adoption.** Reuse `Effect`, `Layer`, `Context` and `Scope` (all in
use). Build `runMain` on `Runtime` (planned).

### 35. JSON-RPC and OpenRPC

**Concept.** `@efkit/rpc-jsonrpc` serves [JSON-RPC 2.0](https://www.jsonrpc.org/specification)
as another `@efkit/rpc` protocol, shaped exactly like `@efkit/rpc-trpc`: a
method decorator that declares the handler's event, `@Payload` and `@Response`
from `@efkit/schema/jsonrpc` that declare its Effect schemas, a `jsonRpcServer`
adapter definition and a `UseJsonRpc` shorthand for `UseRpc`. The same
declarations produce an [OpenRPC](https://www.open-rpc.org/docs) document, which
the server answers through `rpc.discover` and `@efkit/schema-cli` writes
without listening, as it writes tRPC's OpenAPI document.

**Build.** No separate spec: this item is the spec. The package mirrors
`@efkit/rpc-trpc` file for file. Effect supplies the protocol, as `@trpc/server`
does for tRPC: `RpcSerialization.jsonRpc` decodes requests, notifications and
batches and encodes the responses, and `OpenRpc.fromRpcGroup` generates the
document from `Rpc` contracts built from the declared schemas. Dispatch stays
with Efkit's bus and `RpcLifecycle`; no Effect RPC server runs.

- **Declaration.** `JsonRpcMethod(name)` is `On("jsonrpc:<name>")`, as
  `Procedure` is `On("trpc:<type>.<name>")`; `jsonRpcMethods` reads the name
  back from the event and the schemas from `documentation.payload` and
  `documentation.responses`. `jsonrpc` joins `eventNamespaces` in
  `@efkit/events`. A handler needs `JsonRpcMethod`, `@Payload` and `@Response`,
  and names are unique across the adapter's registrations, as tRPC requires.
  JSON-RPC reserves the `rpc.` prefix, so a name may not start with it.
  `@Payload` takes a struct for by-name params or a tuple for by-position
  params, the two forms JSON-RPC allows and `OpenRpc` documents.
- **Adapter.** `jsonRpcServer(options?, token?)` returns an
  `RpcAdapterDefinition` with `protocol: "jsonrpc"`, a `generator` and a
  `mount` that registers HTTP handlers on the shared `HttpModule` with
  `UseHttp`, so the host provides the Effect `HttpServer`. `JsonRpcAdapter`
  serves through `FetchHandler` and `HostCalls` and aborts running calls when
  it closes. Each request body goes through
  `RpcSerialization.jsonRpc({ controlMessages: false })`, which makes the
  decoded `Request` messages Efkit calls and encodes each call's `Exit`.
  `@efkit/rpc` supplies registration, grouping by adapter token,
  `RpcLifecycle`, owner-scoped dispatch, middleware and error handlers.
- **Call.** A call dispatches through `bus.prepareContextDispatch` with source
  `jsonrpc`, as `trpcCall` does: the `guard` hook decodes `params` with the
  `@Payload` schema into `context.payload`, and the `result` hook encodes the
  value with the `@Response` schema. A decode failure is an
  `InvalidJsonRpcParams`, as gRPC's is an `InvalidGrpcPayload`.
- **Errors.** The adapter builds the failed `Exit` itself, because the
  serializer copies the failure's `message` and its whole cause into the
  response. An `InvalidJsonRpcParams` answers `-32602` and any other failure
  `-32603`, each with a fixed message, as gRPC answers `INVALID_ARGUMENT` or
  `INTERNAL` with fixed details. A method no handler declares answers
  `-32601`. A body that is not JSON answers `-32700`. The serializer drops an
  item that is not a request and reports it to `onDecodeError`; the adapter
  answers each with `-32600` and a null `id`. A failure goes to
  `bus.reportError` with source `jsonrpc` and step `rpc.request`. Error
  handlers register only in `errorHandlers` and report, as for every RPC
  protocol.
- **Endpoint.** `JsonRpcServerOptions` is `{ path? }`, a value or a generator,
  with the semantics of tRPC's `basePath`: a path known at declaration mounts
  the exact route and is recorded in `settings`; a path read from a provider at
  bootstrap mounts `*` and the adapter answers 404 outside it. The route takes
  every HTTP method, as tRPC's does, and the adapter answers 405 to any but
  POST. A request with no `id` is a notification and runs without a response,
  and a body whose requests are all notifications answers `204`.
- **OpenRPC document.** `jsonRpcOpenRpc(methods, operations)` builds an
  `RpcGroup` of `Rpc.make(name, { payload, success })` contracts, annotates
  each with `OpenRpc.Summary` and `OpenRpc.Description` from
  `documentation.operation`, and returns `OpenRpc.fromRpcGroup` with the info
  `{ title: "JSON-RPC", version: "1.0.0" }` and, when the path is known, a
  server at it. The document is OpenRPC 1.3.2 with Effect's `x-effect-*`
  extensions, whatever `OpenRpc` produces. The adapter's `generator` holds
  `jsonRpcMethods` and `jsonRpcOpenRpc`, so the schema package reads them from
  the definition as it reads tRPC's methods, and the adapter calls the same
  function.
- **Discovery.** The adapter answers `rpc.discover`, the method the OpenRPC
  specification names for service discovery, with that document, built once
  when the adapter starts. It is not a declared handler and takes no part in
  the lifecycle.
- **CLI.** `jsonRpcOpenRpcGenerator` joins `trpcOpenApiGenerator` in
  `@efkit/schema/generators/rpc` and is added to the generators
  `@efkit/schema-cli` loads. `SchemaType` gains `"openrpc"`, so the command
  takes `--type openrpc` and writes a `jsonrpc.openrpc` document per adapter,
  as it writes `trpc.openapi`.
- **Packaging.** The package lives in the `packages/rpc` folder and depends on
  `@efkit/rpc`, `@efkit/events`, `@efkit/http` and `effect`, like tRPC. Add
  the `@efkit/schema/jsonrpc` entrypoint beside `@efkit/schema/trpc`, and the
  `tsconfig` and `tsdown` entries tRPC has. Update `@efkit/rpc`'s README and
  the RPC guide in `docs/module-authoring.md`, the lifecycle sources table in
  `docs/lifecycles.md`, `docs/architecture.md` and `docs/packages.md`, the RPC
  page of the documentation site, `apps/docs/src/reference-packages.mjs`, the
  rate-limit README's list of protocol failures, and the scaffolder template
  beside the tRPC one. Add a handler to the protocol example.

```ts
@Module()
@UseJsonRpc({ handlers: [GetUser] }, { path: "/rpc" })
class UsersModule {}

const GetUserInput = Schema.Struct({ id: Schema.String });

@JsonRpcMethod("user.get")
@Payload(GetUserInput)
@Response(User)
class GetUser {
  handle(context: EventContext<unknown, typeof GetUserInput.Type>) {
    return users.find(context.payload!.id);
  }
}
```

Prove with tests: the specification's examples (named and positional params,
notification, batch with mixed results and errors, a batch of one, every
standard error code), including the cases where the serializer deviates, such
as a request that is not valid JSON-RPC and a null `id`; that no failure
message or cause reaches the wire; `rpc.discover`; owner-scoped providers and a
shared adapter token across modules; cancellation when the HTTP request
aborts; a live proof with an off-the-shelf client, named
`*.integration.test.ts` because it listens on a port; and the generated
document validated against the OpenRPC meta-schema.

**Effect adoption.** Reuse `Effect`, `Schema` and `effect/http` (all in use).
`RpcSerialization`, `OpenRpc`, `Rpc` and `RpcGroup` from `effect/rpc` are
planned for this item.

## Milestone 6: Cloud platforms

### Serverless trigger mapping

The serverless platforms in this milestone adapt triggers to three existing
Efkit concepts: HTTP handlers, triggered or scheduled task handlers, and
message handlers. Each selected handler becomes its own function or Worker.
The following are candidate mappings for platform-native triggers, not current
implementations or a claim that every combination is equivalent:

| Platform   | HTTP                                             | Triggered task                                  | Scheduled task                                     | Messaging                                                    |
| ---------- | ------------------------------------------------ | ----------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------ |
| Azure      | HTTP trigger                                     | Queue Storage or Service Bus queue              | Timer; scheduled Service Bus messages              | Queue Storage, Service Bus queue/topic, Event Grid           |
| AWS        | API Gateway HTTP API or function URL             | SQS or direct Lambda invocation                 | EventBridge rule or Scheduler                      | SQS, SNS, EventBridge event bus, S3 notifications            |
| Cloudflare | Worker `fetch`                                   | Queues consumer                                 | Worker `scheduled`; delayed queue messages         | Queues, including R2 notifications delivered through a queue |
| Vercel     | Function `fetch`                                 | Queues callback                                 | Schedules function, path, or queue target          | Queues callback                                              |
| Google     | Cloud Run function HTTP or service HTTP endpoint | Cloud Tasks HTTP target or Pub/Sub via Eventarc | Cloud Scheduler HTTP target; scheduled Cloud Tasks | Pub/Sub and Cloud Storage events via Eventarc                |

These are examples, not exhaustive provider catalogs. Classify additional
platform-native triggers by their actual input and delivery contract. Storage
notifications can be messages when an adapter maps their event identity and
payload without losing required semantics. A platform's request/response,
session, checkpoint, or stateful trigger that cannot be represented by an HTTP
handler, task, or message is outside these adapters.

See the provider references for [Azure bindings](https://learn.microsoft.com/en-us/azure/azure-functions/functions-triggers-bindings),
[AWS Lambda event sources](https://docs.aws.amazon.com/lambda/latest/dg/lambda-services.html),
[Cloudflare Worker handlers](https://developers.cloudflare.com/workers/runtime-apis/handlers/),
[Vercel Queues](https://vercel.com/docs/queues),
[Vercel Schedules](https://vercel.com/docs/schedules), and
[Google Eventarc events](https://docs.cloud.google.com/eventarc/docs/reference/supported-events).

Vercel Queues and Schedules are beta. Cloud Run services may instead run an
ordinary HTTP server with multiple Efkit routes.

A CloudEvents-native trigger (Event Grid, Pub/Sub, Eventarc, Knative) is decoded once with
`CloudEventCodec` from `@efkit/events`: `decode` for the structured encoding, `decodeBinary` for the
HTTP binary encoding, then `toDispatch` maps the envelope onto the internal event. The adapter
supplies the application's prefix with `eventPrefix(app.name)`.

A queue or topic can carry either task input or a message, but deployment
configuration must explicitly select the handler and concept. A triggered
`@OnTask` receives its named task input and schema validation; an `@OnSchedule`
handler receives no task input. A scheduled queue message can carry a named
`@OnTask` input; a timer can invoke an `@OnSchedule` handler. Messaging must preserve the declared message
identity, decoding, and lifecycle. Do not infer the concept or event name from
the transport alone. Scheduled or queue delivery is not an ordinary HTTP
handler merely because a provider delivers it over HTTP.

Platform adapters and `@efkit/schema-cli` generation must require the trigger,
destination, schedule, and authorization settings needed by the chosen mapping.
Preserve delivery acknowledgement, failure and retry semantics, payloads,
timing, and per-invocation cleanup. Reject unsupported, ambiguous, or
unrepresentable triggers and schedules; triggers that do not fit these three
concepts are not supported. Support runtime task submission or schedule changes
only where an adapter can honor the existing task API, and report unsupported
operations explicitly. Check provider-specific runtime, hosting-plan and
extension requirements, subscription topology, batching, ordering,
checkpoints, retries, and schedule limitations for each mapping. A handler per
function does not itself guarantee message fan-out: configure the provider's
subscriptions or queues to preserve the intended delivery.

### 26. Azure Functions platform

**Concept.** Deploy an Efkit application to Azure Functions using the Node.js
v4 programming model. Each registered handler selected for deployment becomes
one Azure function with its own trigger. Azure invokes the existing Efkit
handler and lifecycle; the application does not run its own listener.

**Build.** Provide an Azure platform integration that replaces Effect's HTTP
server service at the host boundary, as the uWebSockets.js adapter does for its
transport. Adapt Azure's HTTP request and invocation context to the existing
Effect HTTP request and Efkit HTTP context, then translate the Effect response
back to Azure. Preserve routes, payloads, response status and headers,
middleware, module-scoped DI, error handling, cancellation, and scoped cleanup.

Use the same platform approach for Azure messaging and task triggers, adapting
their invocation data to the existing messaging and task lifecycles. Azure
owns trigger delivery and scheduling; preserve the capabilities' dispatch,
validation, middleware, and failure semantics. Define which Azure trigger
bindings each handler supports, and reject configurations or schedules that
cannot be represented instead of silently changing them. Keep platform-specific
adapters and generated bindings separate from the shared event engine so other
serverless platforms can use the same approach.

Consider a separate package with a host function that treats the existing root
module as a reusable serverless application. `ManagedRuntime` could keep
Layer-built services for warm invocations while each invocation runs in its own
scope. Decide the host API and how it starts and disposes the application later;
preserve the existing `createApplication` behavior. Account for cached startup
failures, concurrent invocations, and hosts that can terminate without cleanup.

**Schema generation.** Extend `@efkit/schema-cli` to inspect registered HTTP,
messaging, and task handlers and generate Azure function manifest files plus
the executable v4 registrations and entrypoints that consume them. Include
each function's name, handler, trigger, and required binding configuration.
The [Azure Node.js v4 model](https://learn.microsoft.com/en-us/azure/azure-functions/functions-reference-node)
registers functions in code, so manifest data alone is not a deployable
registration. Generate one function per selected handler; report duplicate
names, unsupported bindings, ambiguous triggers, and required declarations
that cannot be resolved statically. Do not silently omit DI-backed
registrations from a deployment.

For example, an application registers ordinary HTTP, message, and scheduled
task handlers. The host supplies the selected messaging and task adapters:

```ts
@Get("/orders/:id")
class GetOrder {
  *handle() {
    const params = yield* HttpRouter.params;
    return HttpServerResponse.jsonUnsafe({ id: params.id });
  }
}

@OnMessage("order-created")
class OrderCreated {
  *handle(context: MessagingEventContext) {
    const orders = yield* serviceKey(Orders);
    yield* orders.process(context.message);
  }
}

@OnSchedule("0 */5 * * * *", { id: "expire-orders" })
class ExpireOrders {
  *handle() {
    const orders = yield* serviceKey(Orders);
    yield* orders.expire();
  }
}

@Module()
@UseHttp({ handlers: [GetOrder] })
@UseMessaging({ adapter: OrderEvents, handlers: [OrderCreated] })
@UseTasks({ adapter: TaskAdapter, token: Tasks, handlers: [ExpireOrders], schemas: {} })
class AppModule {}
```

The proposed generator command is:

```sh
node dist/cli.js schema:generate --type azure-functions
```

For the HTTP handler, a generated Efkit manifest could have this shape:

```json
{
  "name": "GetOrder",
  "owner": "AppModule",
  "handler": "GetOrder",
  "trigger": {
    "type": "http",
    "methods": ["GET", "HEAD"],
    "route": "orders/{id}",
    "authLevel": "anonymous"
  }
}
```

This is Efkit's proposed generator output, not an Azure `function.json`.
The generator translates Efkit route parameters to Azure route parameters and
includes `HEAD` for the existing GET behavior. The example uses anonymous Azure
authorization so Efkit's guards can enforce the application's own policy;
authorization level must be configurable for deployment.

For the message and scheduled task handlers, the corresponding per-function
manifests could be:

```json
{
  "name": "OrderCreated",
  "owner": "AppModule",
  "handler": "OrderCreated",
  "eventName": "order-created",
  "trigger": {
    "type": "storageQueue",
    "queueName": "orders",
    "connection": "OrdersStorage"
  }
}
```

```json
{
  "name": "ExpireOrders",
  "owner": "AppModule",
  "handler": "ExpireOrders",
  "trigger": {
    "type": "timer",
    "schedule": "0 */5 * * * *"
  }
}
```

Queue and connection settings come from explicit, statically inspectable
deployment configuration, not from the message handler's name. `OrdersStorage`
names an Azure application setting; it is not a connection string in the
generated output.

The corresponding generated v4 registrations, with internal platform bridges
shown as `invokeHttp`, `invokeMessage`, and `invokeTask`, would look like:

```ts
import { app } from "@azure/functions";
import { invokeHttp, invokeMessage, invokeTask } from "../azure-runtime.js";

app.http("GetOrder", {
  methods: ["GET", "HEAD"],
  route: "orders/{id}",
  authLevel: "anonymous",
  handler: (request, context) => invokeHttp("AppModule", "GetOrder", request, context),
});

app.storageQueue("OrderCreated", {
  queueName: "orders",
  connection: "OrdersStorage",
  handler: (message, context) => invokeMessage("AppModule", "OrderCreated", message, context),
});

app.timer("ExpireOrders", {
  schedule: "0 */5 * * * *",
  handler: (timer, context) => invokeTask("AppModule", "ExpireOrders", timer, context),
});
```

Each bridge adapts its Azure input and invocation context and dispatches
through the owning module's HTTP, messaging, or task lifecycle. Message
decoding and matching, delivery failure, retry, and acknowledgement must
retain the capability's behavior. The Azure host must load the compiled
registrations through the function app's `package.json` entry point.
For this example, its `host.json` sets an empty HTTP route prefix so Azure's
default `/api` prefix does not change the Efkit route:

```json
{
  "version": "2.0",
  "extensions": {
    "http": { "routePrefix": "" }
  }
}
```

Preserve the host's other settings when configuring the route prefix.

See Microsoft's [Node.js developer reference](https://learn.microsoft.com/en-us/azure/azure-functions/functions-reference-node?pivots=nodejs-model-v4),
[HTTP trigger reference](https://learn.microsoft.com/en-us/azure/azure-functions/functions-bindings-http-webhook-trigger),
[queue trigger reference](https://learn.microsoft.com/en-us/azure/azure-functions/functions-bindings-storage-queue-trigger),
[timer trigger reference](https://learn.microsoft.com/en-us/azure/azure-functions/functions-bindings-timer),
and [host.json reference](https://learn.microsoft.com/en-us/azure/azure-functions/functions-host-json).

Test deterministic generation and handler-to-function mapping, then run the
generated functions with the Azure Functions host. Cover HTTP requests,
messaging and scheduled task invocations, middleware and error handling,
concurrent invocations, cancellation, and resource cleanup.

**Effect adoption.** Reuse `HttpServer`, `HttpServerRequest`,
`HttpServerResponse`, `HttpRouter`, and `Scope` (all in use).

### 27. Web Fetch hosts

**Concept.** Deploy each selected `UseHttp` handler as its own Web `fetch`
function on [Vercel Functions](https://vercel.com/docs/functions/runtimes/node-js)
or Worker on [Cloudflare](https://developers.cloudflare.com/workers/runtime-apis/handlers/).
Each entrypoint receives a Web `Request`, runs the selected Efkit handler, and
returns a Web `Response` without opening a listening socket.

**Build.** Create a reusable host boundary for the existing application module
and HTTP lifecycle. Evaluate Effect's `HttpRouter.toWebHandler` for the
conversion, without assuming the existing application can already be supplied
as its Layer. The existing `FetchHandler` adapts a Fetch implementation into an
Efkit handler, so the inbound bridge goes in the opposite direction. Preserve
route prefixes, middleware, error handling, cancellation, response streaming,
and per-request scopes. Adapt platform-specific request context and bindings
without retaining one invocation's state across others.

Extend `@efkit/schema-cli` to generate an entrypoint and deployment mapping for
each selected handler. Each entrypoint must target its handler and owner module
without dispatching to an unrelated handler. For example, the following sketches
a proposed host API for `GetOrder`; its name and lifecycle are not decided:

```ts
const host = createFetchHost(AppModule, GetOrder);

export default {
  fetch(request: Request) {
    return host.fetch(request);
  },
};
```

For generated Vercel entrypoints under `api/`, a minimal `vercel.json` can
configure the functions:

```json
{
  "functions": {
    "api/**/*.ts": { "maxDuration": 30, "supportsCancellation": true }
  }
}
```

For a generated Cloudflare entrypoint at `src/get-order.ts`, a minimal
`wrangler.jsonc` can select that handler's Worker and compatibility settings:

```jsonc
{
  "name": "get-order",
  "main": "src/get-order.ts",
  "compatibility_date": "2026-08-03",
  "compatibility_flags": ["nodejs_compat"],
}
```

Configure each Vercel function's route or rewrite to preserve the Efkit route
and method. Cloudflare Worker routes match URL patterns, not HTTP methods;
evaluate routing for handlers sharing a path or needing unsupported patterns.
Reject mappings that cannot preserve dispatch rather than silently sending
requests to the wrong handler. Separate functions can increase deployment and
cold-start overhead compared with a shared function.

For Cloudflare, verify Node and dependency compatibility, isolate lifetime,
bindings, streaming, and Effect's module-scope initialization and scheduler
guidance. Deploy each selected Cloudflare `queue` or `scheduled` handler as its
own Worker and adapt its events to the existing
messaging and task lifecycles with platform-specific configuration and delivery
semantics; do not treat them as HTTP requests. Adapt Vercel Queues and Schedules
to the configured messaging or task handler with the same constraints.

Test on both hosts: handler-to-function mapping, route and method selection,
concurrent requests, request-local isolation, errors, cancellation, streaming,
and resource cleanup. For Cloudflare, also test queue retries and scheduled
invocation dispatch.

**Effect adoption.** Reuse `HttpRouter`, `HttpServerRequest`,
`HttpServerResponse`, and `Scope` (all in use). Evaluate `ManagedRuntime`
at the host boundary as described in item 26.

### 28. AWS Lambda platform

**Concept.** Deploy each selected Efkit handler as its own AWS Lambda function
with an HTTP, queue, or scheduled event source. Adapt each invocation to the existing HTTP,
messaging, or task lifecycle and keep AWS-specific trigger bindings outside the
shared event engine.

**Build.** Extend `@efkit/schema-cli` to generate deployment configuration and
entrypoints from statically inspectable handler declarations. Preserve
module-scoped DI, middleware, errors, cancellation, and scoped cleanup; reject
ambiguous or unsupported mappings instead of omitting handlers. Configure
routes, queue sources, schedules, IAM, and authorization explicitly. Cover
delivery, retries, and per-record failures when processing batches.

AWS Lambda does not prescribe the Efkit manifest above; an
[AWS SAM template](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-resource-function.html)
could express the functions from item 26 and their event sources as follows:

```yaml
AWSTemplateFormatVersion: "2010-09-09"
Transform: AWS::Serverless-2016-10-31
Globals:
  Function:
    Runtime: nodejs24.x
    CodeUri: .
Resources:
  OrdersQueue:
    Type: AWS::SQS::Queue
  GetOrder:
    Type: AWS::Serverless::Function
    Properties:
      Handler: dist/functions/get-order.handler
      Events:
        Get:
          Type: HttpApi
          Properties:
            Path: /orders/{id}
            Method: GET
        Head:
          Type: HttpApi
          Properties:
            Path: /orders/{id}
            Method: HEAD
  OrderCreated:
    Type: AWS::Serverless::Function
    Properties:
      Handler: dist/functions/order-created.handler
      Policies:
        - SQSPollerPolicy:
            QueueName: !GetAtt OrdersQueue.QueueName
      Events:
        Orders:
          Type: SQS
          Properties:
            Queue: !GetAtt OrdersQueue.Arn
            BatchSize: 1
  ExpireOrders:
    Type: AWS::Serverless::Function
    Properties:
      Handler: dist/functions/expire-orders.handler
      Events:
        Schedule:
          Type: Schedule
          Properties:
            Schedule: "cron(0/5 * * * ? *)"
```

Each generated Lambda entrypoint adapts its event and context to the same Efkit
lifecycle. The SQS example uses one record per invocation; batching needs
explicit per-record failure and retry handling. The schedule runs at five-minute
boundaries in UTC, matching the example Azure timer when its app uses UTC.
Queue resources, IAM, HTTP authorization, and schedule settings must come from deployment
configuration. Reject mappings that cannot preserve the declared behavior.
See AWS SAM's [HTTP API](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-property-function-httpapi.html),
[SQS](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-property-function-sqs.html),
and [schedule](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-property-function-schedule.html)
event references.

Test generated templates and entrypoints with the Lambda runtime, including
HTTP route parity, SQS retries and batches, scheduled tasks, concurrency, and
cleanup.

**Effect adoption.** Reuse `HttpRouter`, `HttpServerRequest`,
`HttpServerResponse`, and `Scope` (all in use).

### 29. Google Cloud platforms

**Concept.** Run ordinary Efkit HTTP applications on
[Cloud Run services](https://docs.cloud.google.com/run/docs/container-contract)
with their existing HTTP router and host-selected Effect server. Separately,
deploy each selected Efkit handler as its own
[Cloud Run function](https://docs.cloud.google.com/run/docs/write-functions)
and adapt its HTTP or Eventarc invocation to the corresponding lifecycle.

**Build.** For a Cloud Run service, configure the host to listen on `0.0.0.0`
and the injected `PORT`; leave routing with `UseHttp`. For Cloud Run functions,
adapt HTTP and CloudEvents entrypoints, including Pub/Sub and Cloud Storage
events, to the appropriate registered handlers where a supported message or task
mapping is configured. Eventarc delivers CloudEvents to Cloud Run services over
HTTP, so decode and authenticate the event before dispatch rather than treating
its transport as a normal application route. Adapt authenticated Cloud Scheduler
invocations to scheduled task handlers.
Generate entrypoints and deployment metadata from static declarations where
needed, with explicit event source and trigger configuration. Reject unsupported
mappings and preserve delivery failures, retries, invocation isolation, and
scoped cleanup.

A minimal Cloud Run service configuration could use:

```yaml
apiVersion: serving.knative.dev/v1
kind: Service
metadata:
  name: efkit-app
spec:
  template:
    spec:
      containers:
        - image: REGION-docker.pkg.dev/PROJECT/REPOSITORY/efkit-app:TAG
          ports:
            - containerPort: 8080
```

Replace the image reference for the deployment. Cloud Run injects `PORT`; the
application host must use it and listen on `0.0.0.0`.

Test an ordinary Cloud Run HTTP service separately from function and Eventarc
invocations, including HTTP routing, CloudEvents, retries, concurrent requests,
and cleanup. See [Eventarc triggers](https://docs.cloud.google.com/run/docs/triggering/trigger-with-events).

**Effect adoption.** Reuse `HttpRouter`, `HttpServerRequest`,
`HttpServerResponse`, and `Scope` (all in use).
