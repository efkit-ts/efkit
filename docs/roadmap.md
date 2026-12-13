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

4. **Extensions (32).** Add feature flags as a standalone module with
   database, LaunchDarkly and Upstash adapters: one adapter for the
   application, a decision per event, and branches that are ordinary services.

5. **Gateway and personalization (17, 33).** Release the GraphQL gateway and
   the personalization module. Validate HTTP, gRPC, and GraphQL upstreams
   using an existing identity provider.

6. **Cloud platforms (26-29).** Release the serverless integrations for
   Azure, Web Fetch hosts, AWS, and Google Cloud on one trigger mapping.

## Dependency graph

Arrows point from a prerequisite to the item it unblocks. Only direct
dependencies between roadmap items are shown.

```mermaid
flowchart LR
    subgraph extensions["M4: Extensions"]
        n32["32 Feature flags"]
    end

    subgraph gateway["M5: Gateway and personalization"]
        n17["17 GraphQL gateway"]
        n33["33 Personalization"]
    end

    subgraph platforms["M6: Cloud platforms"]
        n26["26 Azure Functions platform"]
        n27["27 Web Fetch hosts"]
        n28["28 AWS Lambda platform"]
        n29["29 Google Cloud platforms"]
    end

```

## Milestone 4: Extensions

### 32. Feature flags

**Concept.** `@efkit/feature` turns a flag service into services an
application already knows how to read. A feature is a typed token:
`Feature.enable` and `Feature.variant` declare it, `@UseFeatures` registers
it on a module, and `yield* featureKey(MyFeature)` reads the branch the
adapter selects. One adapter serves the application, a decision holds for
one event, and an adapter failure or an unknown value selects the default.

**Build.** A branch is a token, a generator that reads what it needs, or an
Effect. Each is a singleton built once at startup in the module's scope, so
a wiring mistake fails before any hook runs, and a token branch names a
singleton provider. The keys of `variants` are the allowed values: they
already list what a schema would repeat.

A feature has the `request` lifetime: it is evaluated once per DI operation
and every reader in that operation shares the branch. A dispatched event and
each module's `execute` hook are operations; the start and ready hooks are
not. The adapter's `evaluate(key, subject)` may return a value, a Promise,
an Effect or a generator, and `Effect.exit` turns a failure into the default.
A string, a number or a boolean selects the branch of that name; anything
else selects `default`. `Feature.enable(key, on, off)` is
`Feature.variant(key, { variants: { true: on, false: off }, default: "false" })`.

`UseFeatureFlags(options)` registers `FeatureFlagsModule`, a global module
admitted once per application. Its options are `LazyOptions`, so a generator
reads the declaring module's providers. The module binds `FeatureFlagAdapter`
in its own scope, which every module reaches, so a module with features
imports nothing. `UseFeatureFlags` takes an adapter instance or an
`AdapterDefinition`, the token and the provider that builds and closes one. It
builds a definition in the declaring module's scope and hands the built adapter
to the module, as `HealthModule` builds the services a registration names.
`UseFeatures` composes `UseLayer` decorators on its module
and reads the adapter through a singleton, so an application without
`UseFeatureFlags` fails at startup with `Missing provider: FeatureFlagAdapter`.
`featureKey` is `serviceKey` re-exported: the compiler gives its calls their
receiver because it resolves `serviceKey` by symbol identity through any
alias.

The subject is the event a decision is made for. A request factory reads the
running lifecycle context through `CurrentLifecycleContext`
(`@efkit/core/runtime`). A child dispatch inherits the parent context through
its prototype and shares its operation, so a chain resolves with the subject
of the event that started it. The subject is the event's CloudEvents
attributes and its `actor`, without `data`.

`EventContext` gains `actor?: EventActor`, `{ id, displayname? }`, which the
stage that authenticates writes as validation middleware writes `payload`.
The actor belongs on the context, not on the CloudEvent:

1. A guard runs after the dispatch bound `context.event`, and that property
   is non-writable.
2. A child event copies extension attributes only from a received envelope,
   while a child context inherits the properties of its parent.
3. The CloudEvents JSON format maps attributes to booleans, integers and
   strings, so a structured actor could not cross a broker without an
   extension mapping of its own.

A publisher that needs the actor on the wire copies it into the outbound
envelope.

Three adapters ship prebuilt. A flag row is a key and a boolean or a
branch name.

- `databaseFeatureFlags({ load, refresh })` reads the rows through a `load`
  written with the application's ORM, as a Promise, an Effect or a generator.
- `launchDarkly(sdkKey)` wraps `@launchdarkly/node-server-sdk`. The evaluation
  is `variation(key, context, default)`. The context key is `actor.id`, or the
  event's `correlationid` when the event has no actor.
- `upstashFeatureFlags({ url, token, refresh })` reads one Redis hash through
  `@upstash/redis`, an HTTP client, so it also runs where a host cannot open
  a socket.

The two storage adapters keep the rows and read again once `refresh` has
elapsed, measured with `Clock`, so an evaluation never waits for a query. The
LaunchDarkly and Upstash adapters are packages of their own,
`@efkit/feature-launchdarkly` and `@efkit/feature-upstash`, each with its SDK
as a peer dependency. Neither SDK requires `reflect-metadata`. Their provider
creates the client when it acquires, waits for LaunchDarkly's initialization,
and its `dispose` closes the client at shutdown.

```ts
// features.ts
import { serviceKey } from "@efkit/core";
import { Feature } from "@efkit/feature";
import { Effect } from "effect";

const FastRefunds = Feature.enable("payments.fast-refunds", FastRefundService, SlowRefundService);

const Checkout = Feature.variant("checkout.experiment", {
  variants: {
    control: CheckoutV1,
    redesigned: function* () {
      return yield* serviceKey(CheckoutV2);
    },
    pilot: Effect.succeed(new PilotCheckout()),
  },
  default: "control",
});

// payment.module.ts
@Module()
@UseLayer(CheckoutV1)
@UseFeatures({ features: [Checkout, FastRefunds] })
class PaymentModule {}

// app.module.ts
@Module()
@UseFeatureFlags({
  adapter: launchDarkly(sdkKey),
  // or databaseFeatureFlags({ load: () => orm.find(FeatureFlag).then(toFlags), refresh: "30 seconds" })
  // or upstashFeatureFlags({ url, token, refresh: "30 seconds" })
})
@UseModule(PaymentModule)
class AppModule {}

// The stage that authenticates
@OnStage(HttpRequestLifecycle, "guard")
class Authenticate {
  authenticate(context: RequestContext) {
    context.actor = { id: user.id, displayname: user.name };
  }
}

class CheckoutService {
  *quote(cart: Cart) {
    const checkout = yield* featureKey(Checkout);
    return checkout.quote(cart);
  }
}
```

Test declaration validation and branch inference; the three branch forms;
one evaluation per operation and per dispatched event; the default on each
failure form and on an unknown value; startup failures for a missing adapter,
a second `UseFeatureFlags`, a feature on two modules and a token branch that
names a request provider; options that read the declaring module's
providers; the subject a child dispatch inherits and the subject without an
actor; each storage adapter's cache and refresh; and the LaunchDarkly and
Upstash adapters against stand-ins for their clients, with live cases as
integration tests.

**Effect adoption.** Reuse `Effect`, `Exit`, `Duration` and `Clock` (all in
use).

## Milestone 5: Gateway and personalization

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
