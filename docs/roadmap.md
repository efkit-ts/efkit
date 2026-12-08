# Roadmap

> For maintainers and agents. Kind: roadmap.

Milestones set the release order. Item numbers are references, and unblocked
work can run in parallel. An item is removed when it ships.
The examples are API sketches; imports and unrelated wiring are omitted.
Read [Architecture](./architecture.md) for current behavior and the
[Effect API adoption tracker](./effect-adoption.md#effect-api-table) for
API status. Each item distinguishes APIs already in use from
[approved APIs](./effect-adoption.md#approved) it would adopt.

## Release milestones

2. **Packages (10-14).** Release each capability or prebuilt module when it
   and its dependencies are ready.
3. **Gateway and file modules (17, 21, 25).** Release the GraphQL gateway and
   the prebuilt thumbnail and upload modules as they become ready. Validate
   HTTP, gRPC, and GraphQL upstreams using an existing identity provider.
4. **Document generation and downloads (22-24).** Release prebuilt PDF and
   Markdown generators and a resumable download-request module.

## Dependency graph

Arrows point from a prerequisite to the item it unblocks. Only direct
dependencies between roadmap items are shown.

```mermaid
flowchart LR
    subgraph packages["M2: Individual package releases"]
        n10["10 React renderer"]
        n11["11 Client mailer"]
        n12["12 GraphQL subscriptions"]
        n13["13 REST decorators"]
        n14["14 Dynamic OpenAPI endpoint"]
    end

    subgraph gateway["M3: Gateway and file modules"]
        n17["17 GraphQL gateway"]
        n21["21 Thumbnail generator"]
        n25["25 Upload module"]
    end

    subgraph documents["M4: Documents and downloads"]
        n22["22 PDF generator"]
        n23["23 Markdown generator"]
        n24["24 Download requests"]
    end
```

## Milestone 2: Packages

### 10. React renderer

**Concept.** `ReactRenderer` renders trusted React components for HTTP or
email. It accepts a React element or a component with its props. Plain rendering
is the default; `UseReactRenderer` is optional and enables HTML sanitization
inside `render`.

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
Create a draft from `{ subject, body, type? }`, then send it with `to`, `cc`,
and `bcc`. `type` is `"html"` by default or `"plain"` for plain text. The
result reports which recipients the SMTP server accepted or rejected.
Applications choose and call a renderer separately.

**Build.** `UseMailer` wraps [`UseClient`](../packages/client/README.md) for
adapter registration and middleware. `draft` holds the subject, body, and
content type; `send` passes the message and recipients to the client. Map
`"html"` to Nodemailer's `html` field and `"plain"` to its `text` field. Keep
one Nodemailer transporter per adapter and close owned pools at shutdown. Test
both body types, recipient forwarding, and SMTP rejections. An application that
renders a template must resolve it before sending, so rendering failures cannot
send mail.

**Effect adoption.** Reuse `Effect.tryPromise` for `sendMail` and `Scope` for
transporter cleanup (both in use).

```ts
const mailAdapter = smtpMailer(function* () {
  const settings = yield* serviceKey(MailSettings);
  return { transport: settings.smtp, defaults: { from: settings.from } };
});

class OrderMailer {
  async *confirm(order: OrderData, { to, cc, bcc }: MailRecipients) {
    const email = yield* serviceKey(EmailDelivery);
    const renderer = yield* serviceKey(ReactRenderer);
    const content = {
      subject: "Order confirmed",
      body: await renderer.render(OrderConfirmedEmail, { order }),
    };
    return yield* email.draft(content).send({ to, cc, bcc });
  }
}

@Module()
@UseLayer(MailSettings)
@UseLayer(ReactRenderer)
@UseMailer({
  token: EmailDelivery,
  adapter: mailAdapter,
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

**Concept.** Define a resource once from an Effect schema and route names.
Pass it to CRUD decorators; the application supplies the handler logic. A
resource with `name: "person"` and `plural: "people"` uses
`/person/{person_id}` for an individual and `/people` for the collection.
Object options require `name`; if `plural` is omitted, the collection uses
`name`. A single string also names both routes:
`Resource(Person, "person")` uses `/person/{person_id}` and `/person`.

The optional `id` is an Effect schema for the individual route's path
parameter; it defaults to `Schema.String`. Decode and validate the parameter
with that schema before the handler runs. An invalid ID returns HTTP 400.

```ts
const Person = Schema.Struct({ id: Schema.String, name: Schema.String });

// Collection: GET /people. Individual: GET /person/{person_id}.
const PersonResource = Resource(Person, { name: "person", plural: "people" });

// Collection: GET /person. Individual: GET /person/{person_id}; ID is a string.
const PersonWithOneName = Resource(Person, "person");
const PersonWithoutPlural = Resource(Person, { name: "person" });

// An individual route decodes a numeric ID from its path.
const NumericPerson = Schema.Struct({ id: Schema.Number, name: Schema.String });
const NumericPersonResource = Resource(NumericPerson, {
  name: "person",
  plural: "people",
  id: Schema.FiniteFromString,
});

@ReadOne(PersonResource) // GET /person/{person_id}; describes a Person response.
class GetPerson implements ReadOneResourceHandler<typeof PersonResource> {
  *handle({ payload }: ReadOneContext<typeof PersonResource>) {
    const people = yield* serviceKey(PeopleService);
    return yield* people.read(payload.path.person_id);
  }
}

@Module()
@UseHttp({ handlers: [GetPerson] })
class PeopleModule {}
```

**Nested resources.** Set `parent` to another resource to place a child under
one parent entity. Supply the child resource's name explicitly, using the same
required `name` and optional `plural` rules as for a top-level resource:

```ts
const HotelResource = Resource(Hotel, "hotel");
const RoomResource = Resource(Room, {
  name: "room",
  plural: "rooms",
  parent: HotelResource,
});
```

The room collection is `/hotel/{hotel_id}/rooms`, and an individual room is
`/hotel/{hotel_id}/room/{room_id}`. A parent uses its collection name in the
child path: if the hotel resource specifies `plural: "hotels"`, the collection
path is `/hotels/{hotel_id}/rooms`. Every resource ID parameter is named
`{name}_id`. Decode each parent and child ID with its own resource's `id`
schema, and make the decoded values available in the handler's path payload.
Parent chains follow the same rule.

**List query.** `CreateQueryPayload` creates the predefined query payload from
an application-defined filter schema. Pass it to `Read` with the resource:

```ts
const UserDefinedFilter = Schema.Struct({ role: Schema.Array(Schema.String) });
const QueryInput = CreateQueryPayload(UserDefinedFilter);

@Read(PersonResource, QueryInput)
class GetPeople {
  // Handler implementation omitted.
}
```

An application can instead pass its own query schema as the second argument to
`Read`. Automatic paging metadata is available only with the predefined
query payload, not with a custom shape.

The predefined payload has `filter`, `paging`, and `sort`:

| Payload member | URL query parameter                      | Meaning                                                                                        |
| -------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `filter`       | `filter[role]=admin&filter[role]=editor` | Filter values decoded using the supplied schema; repeated values are preserved.                |
| `paging`       | `page[index]=1&page[size]=10`            | Page index, starting at 1, and page size.                                                      |
| `sort`         | `sort=age,name` or `sort=-age,-name`     | Comma-separated fields as a string array; a leading `-` means descending, otherwise ascending. |

For example:

```text
GET /people?filter[role]=admin&filter[role]=editor&page[index]=1&page[size]=10&sort=-age,name
```

The decoded query payload is:

```json
{
  "filter": { "role": ["admin", "editor"] },
  "paging": { "index": 1, "size": 10 },
  "sort": ["-age", "name"]
}
```

**Response.** By default, resource decorators build a JSON:API-inspired
envelope, not the full JSON:API format. Applications return their data from
the handler; they do not need a separate result utility. A successful response
has HTTP status 200 or 201, `status: "ok"`, and `data` containing one entity
or an array of entities. For example, an unpaged response for one person is:

```json
{
  "data": { "id": "1", "name": "Ada" },
  "status": "ok"
}
```

**Paging metadata.** When the handler uses the predefined query payload and
the request supplies the page parameters, include `metadata` in the response. `pageIndex` and
`pageSize` come from the decoded payload; `total` is the number of matching
items across all pages, supplied by the handler:

```json
{
  "data": [{ "id": "1", "name": "Ada" }],
  "status": "ok",
  "metadata": { "pageIndex": 1, "pageSize": 10, "total": 99 }
}
```

If the page parameters are omitted, or the handler uses a different payload
shape, omit the paging metadata.

**Business errors.** By default, a thrown business error produces HTTP 422
with its name and code as strings. `details` is an optional string:

```json
{
  "status": "error",
  "error": { "name": "BusinessError", "code": "example", "details": "Details" }
}
```

**Custom responses.** Resource decorators can disable their built-in response
schema and both the success and business-error envelopes. The application
then owns those shapes: it can attach `@Response` with its own schema or return
an `HttpServerResponse`, and register error handlers through `errorHandlers`.
Generate OpenAPI responses from the application's declarations in this mode.

**Build.** Follow the naming and pagination patterns in
`.references/vermi-main/packages/protocol/restapi`. Compose route decorators
like `Get` from [`@efkit/http`](../packages/http/README.md) with `Payload` and
`Response` from `@efkit/schema/http`. Build the default envelope before
`Response` validates and serializes it. Decode bracketed filter and page
parameters, repeated filter values, numeric paging values, and comma-separated
sort fields into the predefined query payload. Evaluate `faster-qs` for nested
query decoding, including repeated values, nesting limits, and malformed encoding.
Register handlers with `UseHttp` to reuse routing, the HTTP lifecycle, and
middleware. Headless OpenAPI reads the same resource and response declarations.
A typed interface uses the resource declaration to check the handler's path
inputs and result, including parent IDs and their decoded types. Reject
conflicting parameter names in a parent chain. Integrate business errors with HTTP error handling;
validation failures and unexpected errors retain their own handling.

Test both resource naming forms and the omitted plural, nested routes and IDs,
default and custom ID schemas (including invalid IDs), single and collection
responses, filter and sort decoding, paged and unpaged requests (including a
zero total), custom payloads, business errors, and custom responses.

**Effect adoption.** Reuse `Schema`, `UrlParams`, and `HttpServerResponse`
through HTTP payload validation, query handling, and response serialization
(all in use).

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

## Milestone 3: Gateway and file modules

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

### 21. Thumbnail generator module

**Concept.** A prebuilt module uses Sharp to generate a thumbnail from an
image, requested dimensions, and crop mode, returning appropriate cache headers.

**Build.** Validate the image and transformation options, generate the
thumbnail, and return the image with cache headers that reflect its source and
transformation. Test dimensions, crop modes, invalid inputs, and cache behavior.

**Effect adoption.** Reuse `HttpServerResponse` (in use) for the image
response and cache headers.

### 25. Upload module

**Concept.** A prebuilt upload module registers an HTTP route and handles
multipart file uploads with a separate per-file lifecycle. Applications can
choose storage and attach middleware to name files and react to saved uploads.

**Build.** `UseUpload` composes `UseHttp`, `MultipartUploads`, and file storage
with built-in route handling. Process files from the configured multipart field
after HTTP guards, streaming each file to storage. Default `field` to `files`
and `maxFileSize` to 10 MiB; exceeding the limit returns 413.
Default `allowedMimeTypes` to an empty list, meaning no MIME restriction. When
the list is nonempty, detect file types from content and return 415 for
unknown or disallowed types. An unrestricted upload does not establish that
the file is safe; applications should configure an allowlist where appropriate.
Translate the empty list when calling `MultipartUploads`, whose existing empty
allowlist rejects every file.

Run `UploadLifecycle` for each file: `file-name` before storage, then the
storage handler, then `uploaded` with the saved result. The initial name comes
from the multipart part and middleware can change it. Pass the selected name
to the storage adapter without treating an untrusted name as a filesystem path;
local storage must prevent traversal and collisions. Adapt the existing
`UploadStorage` contract for names without breaking existing `save(stream)`
callers. Resolve the configured adapter token from the declaring module; when
no binding is supplied, use local file storage in a trusted, configured
directory. Do not expose local filesystem paths in the HTTP response.

Keep storage cleanup scoped across the upload lifecycle, including failures in
`uploaded`, multipart processing, and interruption. Preserve the existing
`MultipartUploads.process` behavior for its callers. Define the response shape
and handling of other multipart fields before implementation, and test the
route, field selection, middleware order and name changes, adapter selection,
limits, MIME rejection, and cleanup.

**Effect adoption.** Reuse `Multipart`, `Stream`, `Scope`, `FileSystem`, and
`Path` through the existing HTTP and file-storage integrations (all in use).

```ts
@Middleware()
class UploadMiddleware {
  @OnStage(UploadLifecycle, "file-name")
  *nameFile(ctx: UploadContext) {
    // Change the selected filename here if needed.
  }

  @OnStage(UploadLifecycle, "uploaded")
  *uploaded(ctx: UploadContext) {
    // Save the uploaded result here if needed.
  }
}

@Module()
@UseLayer({ token: UploadStorage, use: S3FileStorageAdapter })
@UseUpload("/uploads", {
  field: "files",
  maxFileSize: 1_000_000,
  allowedMimeTypes: [],
  middleware: [UploadMiddleware],
  adapter: UploadStorage,
})
class MyModule {}
```

## Milestone 4: Document generation and downloads

### 22. PDF generator module

**Concept.** A prebuilt module accepts a document and returns a PDF.

**Build.** Define the supported document input and rendering approach, then
generate PDF output and surface input and rendering errors.

**Effect adoption.** Review the tracker when choosing the document format and
renderer.

### 23. Markdown generator module

**Concept.** A prebuilt module accepts a document and returns Markdown.

**Build.** Define the supported document input and conversion approach, then
generate Markdown output and surface input and conversion errors.

**Effect adoption.** Review the tracker when choosing the document format and
converter.

### 24. Download request module

**Concept.** A download click creates a persistent download request instead of
starting an immediate download. A React component manages the resumable
download, shows progress, and opens the file after completion.

**Build.** Store requests and their state through a database adapter, and
support resuming interrupted transfers. Use SSE for progress updates,
including reconnection and state recovery; transfer the file separately. Open
the completed file where browser permissions allow, with user interaction
where required. Verify persistence, interruption and resume, progress recovery,
authorization, and failures.

**Effect adoption.** Reuse `Stream`, `Sse`, and `Scope` (in use) for
transfers, progress connections, and cleanup.
