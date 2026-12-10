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

3. **Event shape, module policy, extensions, docs site, and configuration
   (32-36).** Migrate the event envelope to CloudEvents 1.0 before the items
   that build on it ship, add the module config policy, regroup prebuilt
   modules under the docs site's Extensions section, rebuild the site's
   interactive elements with React and shadcn/ui, and make application
   configuration a root-module capability.
4. **File and change-tracking modules (21, 22, 25, 30, 31).** Release the
   prebuilt thumbnail, PDF, upload, change-tracking, and state-machine
   modules as they become ready.
5. **Gateway and serverless (17, 26-29).** Release the GraphQL gateway and
   serverless integrations for Azure, Web Fetch hosts, AWS, and Google Cloud.
   Validate HTTP, gRPC, and GraphQL upstreams using an existing identity provider.

## Dependency graph

Arrows point from a prerequisite to the item it unblocks. Only direct
dependencies between roadmap items are shown.

```mermaid
flowchart LR
    subgraph events["M3: Event shape, module policy, extensions, docs site, and configuration"]
        n32["32 CloudEvents event shape"]
        n33["33 Extensions section and package regrouping"]
        n34["34 Docs site UI"]
        n35["35 Config adapter pattern"]
        n36["36 Module config policy"]
    end

    subgraph files["M4: File and change-tracking modules"]
        n21["21 Thumbnail generator"]
        n22["22 PDF generator"]
        n25["25 Upload module"]
        n30["30 Change tracker"]
        n31["31 State machine"]
    end

    subgraph gateway["M5: Gateway and serverless"]
        n17["17 GraphQL gateway"]
        n26["26 Azure Functions platform"]
        n27["27 Web Fetch hosts"]
        n28["28 AWS Lambda platform"]
        n29["29 Google Cloud platforms"]
    end

    n25 --> n21
    n25 --> n22
    n30 --> n31
    n32 --> n30
    n32 --> n31
    n32 --> n17
    n32 --> n26
    n32 --> n27
    n32 --> n28
    n32 --> n29
```

## Milestone 3: Event shape, module policy, extensions, docs site, and configuration

### 32. CloudEvents event shape

**Concept.** Migrate the event engine's envelope to CloudEvents 1.0 so every
boundary — HTTP, messaging, tasks, WebSocket, and serverless triggers —
produces and consumes one standard event shape. The engine keeps its internal
dispatch identity: handler keys, middleware stages, error routing and the
compiled dispatch path stay unchanged; only the envelope the boundaries see
changes. The current `EventMetadata` maps onto the standard attributes:
`invocationId` becomes `id`, `eventName` becomes `type`, the millisecond
`timestamp` becomes RFC 3339 `time`, the existing optional `source` becomes
the required `source`, and `correlationId`/`causationId` become extension
attributes so Efkit's tracing model survives the envelope. `input` becomes
`data`; `params` and `module` stay internal.

```ts
// Every boundary produces and consumes this envelope
interface CloudEvent<T = unknown> {
  specversion: "1.0";
  id: string; // was invocationId
  source: string; // was optional; now required
  type: string; // was eventName
  time: string; // RFC 3339; was a millisecond timestamp
  datacontenttype?: string;
  dataschema?: string;
  subject?: string;
  data: T; // was input
  correlationid?: string; // Efkit extension; was correlationId
  causationid?: string; // Efkit extension; was causationId
}
```

**Build.** Define the envelope decode and encode once and reuse it in each
boundary adapter instead of deriving fields per transport. Support both
encodings: structured, with the full envelope in the payload, for messaging
envelopes and trigger formats such as Event Grid, Pub/Sub, Eventarc, and
Knative; and binary, with attributes as headers and `data` as the body, for
HTTP-based triggers.

```ts
// Structured mode: the full envelope in the payload
const envelope: CloudEvent<{ orderId: string; amount: number }> = {
  specversion: "1.0",
  id: "inv-42",
  source: "orders:service",
  type: "order.paid",
  time: new Date().toISOString(),
  datacontenttype: "application/json",
  data: { orderId: "o-1", amount: 100 },
  correlationid: "corr-7",
};

// Binary mode: attributes as headers, data as the body (HTTP-based triggers)
//   ce-specversion: 1.0          ce-id: inv-42
//   ce-source: orders:service    ce-type: order.paid
//   ce-time: 2026-12-09T08:42:00Z
//   content-type: application/json
//   <body> {"orderId":"o-1","amount":100}
```

Validate at the boundary: `specversion` exactly `"1.0"`,
nonempty `id` and `type`, `source` a URI-reference, RFC 3339 `time`, lowercase
extension attribute names, and content-type-driven decoding with `data_base64`
where the transport requires it. Reject malformed envelopes like any other
decode failure; do not silently drop attributes. Keep `@On` selection,
lifecycles, and error handling unchanged.

```ts
// Each boundary decodes once, then dispatches the internal event unchanged
const event = yield * CloudEventCodec.decode(headers, body);
yield *
  bus.dispatch({
    eventName: event.type, // internal selection key stays as-is
    source: event.source,
    correlationId: event.correlationid,
    input: event.data,
  });
```

**Impact.** This is the envelope every later transport item builds on: the
GraphQL gateway (17) and the serverless platforms (26-29) decode a
CloudEvents-native trigger once instead of per-platform, and the change
tracker (30) and state machine (31) shape their event metadata against the
final attributes rather than the pre-migration names. Messaging and task
envelopes adopt the same shape, and schema-cli's AsyncAPI output can describe
payloads as CloudEvents `data` with the declared `datacontenttype`.

**Effect adoption.** Reuse `Schema` (in use) to declare and validate the
envelope attributes; no new Effect modules.

### 33. Extensions section and package regrouping

**Concept.** The docs site gains an Extensions header menu before API
References, listing prebuilt modules that are not required for core features.
A package moves there only on a clear sign: it is a standalone module composed
from core mechanisms, not a capability contract with adapters or a transport.
Core never depends on an extension: a package moves only when no core package
imports it, or its shared imports are relocated first.
Move `@efkit/rest`, `@efkit/apidocs`, the renderer pair
(`@efkit/renderer` with `@efkit/renderer-react`), and the outbound clients
to Extensions, and give each moved package a page in that section. The Upload
module (25) joins Extensions when it ships; its `@efkit/file-storage`
foundation stays in core.

**Schema generation split.** `@efkit/apidocs` serves OpenAPI and AsyncAPI
documents from resolved declarations; `@efkit/schema-cli` does the same job
with a different output, writing the artifacts instead of serving them. Extract
the OpenAPI, AsyncAPI, proto, and GraphQL generators from `@efkit/schema-cli`
into a `@efkit/schema/generators` entrypoint of the schema package, then point
both extensions at it: `@efkit/apidocs` serves the generated documents and
`@efkit/schema-cli` writes them, each a thin shell over the same generators.
Move `@efkit/schema-cli` to Extensions once the split is done.

**REST refactor.** Change the HTTP `Response` decorator to
`@Response(Model, { status, contentType })`: the model drives validation and
serialization as today, `status` defaults to `200`, and `contentType`
defaults to `application/json`. Add `@ContentType(...)` to `@efkit/http` for
handlers on the request side: the decorator lists the content types the
handler accepts, and a request whose content type is not listed is rejected;
omitting the decorator accepts all content types. `rest` resources surface
both — `@Response` declares the response content type and `@ContentType`
declares the request content types — and the schema generator reads them, so
generated OpenAPI documents carry the per-operation request and response
content types instead of the blanket `application/json`.

**Outbound clients.** The Kafka client held the outbound group back:
`@efkit/messaging-kafka` shares its broker and message codec types with
`@efkit/client-kafka`, so publishing looked like part of the core Kafka story.
Reason it out on the outbound axis: the messaging capability is consume-only
by design, and publishing through `UseClient` is optional work no application
is required to do — the same clear sign as fetch, gRPC, and mail.
`@efkit/client-kafka` is a facade over the broker registered like every other
client; its shared plumbing with `@efkit/messaging-kafka` is an adapter
detail, not a capability distinction. Move the whole outbound family —
`@efkit/client`, `@efkit/client-fetch`, `@efkit/client-grpc`,
`@efkit/client-kafka`, and `@efkit/client-mailer` — to Extensions, and
cross-link the messaging consumer page to them. Core never depends on an
extension. The original design separated the codec by side — the client
encodes outbound messages, the server decodes inbound ones — but both
directions share `MessagingCodec` in `@efkit/client` today, and the consume
side imports it although it only decodes. Move the shared message shape to
`@efkit/utils` before the clients move: `MessageBytes`, `MessageHeaders`,
`MessagingCodec`, and `JsonMessageCodec` are framework-free and belong to the
foundations band, so `@efkit/messaging` and `@efkit/client` import them from
the same neutral package, the consume side drops its client import, and the
encode/decode asymmetry stays in how each side uses the codec. `@efkit/client`
keeps the outbound facade: `MessagingClient`, `MessagingPublication`, and
`MessagingPublish`.

**Docs coverage.** Every built package without a page gets one in its final
section. `@efkit/rest`, `@efkit/apidocs`, the renderer pair, and
`@efkit/file-storage` have no page today; the existing outbound clients page
moves to Extensions with its packages. Keep the reference package index and
API reference generation as they are; the Extensions section is a content
section beside Capabilities, not a change to the reference index.

### 34. Docs site UI

**Concept.** Rebuild the docs site's interactive elements with React and
shadcn/ui, migrating every hand-written HTML and JavaScript component.
The site stays a Starlight documentation site; the migration replaces the
custom elements — theme switch, version selector, section navigation,
banners, and status notices — with shadcn primitives rendered through React
components, keeping the current visual language and behavior. Delete the
per-component `<style>` and inline `<script>` blocks as each element moves.

**Version selector.** Replace the assembled `<details>` dropdown from
`docs-assembly.mjs` and the development-mode `<select>` in `ThemeSelect.astro`
with one React shadcn dropdown. Each version lists its channel label
(latest, stable, or alpha), its version number, and whether the page exists in
that snapshot. Verify with the `check-versions` browser test, which already
asserts the selector shape and per-page availability across snapshots.

**Deployment.** The docs deploy runs on `main` only: the Release workflow
dispatches the Docs workflow on `main` after every publication, because the
assembly reads published snapshots from the GitHub API and the
`github-pages` environment accepts deployments from `main` only. Keep that
shape during the migration; deploys from the `next` branch fail at job
startup and are the known cause of a stale version selector.

### 35. Config adapter pattern

**Concept.** `@UseConfig` turns application configuration into a module
concern with the same adapter shape as other capabilities: the root module
selects an adapter that loads raw values, and a `use` provider merges them
over the application defaults into the host settings. `createApplication`
options become defaults the config module overrides.

**Build.** `@UseConfig({ adapter, schema?, use })` decorates the root module
and is root-only. The adapter is a `ConfigAdapter` class or an adapter
definition with a provider, resolved with the existing `resolveAdapter`
machinery; omitting it selects a builtin Dotenv adapter. Its `load()` returns
the raw values as an Effect, from a dotenv file, process environment, or a
secrets manager. An optional `schema` validates the raw values before `use`
runs; a failure throws, so the application does not start with unvalidated
configuration. The `use` provider is a generator resolving the raw config
service and the current `ApplicationConfig`, and returning the merged
`ApplicationSettings`:

```ts
@Module()
@UseConfig({
  adapter: DotenvConfigAdapter, // omit for the builtin Dotenv adapter
  schema: ConfigEffectSchema, // throws if the raw values fail
  *use() {
    const config = yield* serviceKey(ConfigService);
    const app = yield* serviceKey(ApplicationConfig);

    return config.merge(app, (env) => ({
      environment: env.ENV, // env is already schema-parsed
      timezone: env.TZ,
    }));
  },
})
class Application {}

createApplication(Application); // options are defaults; the config module overrides them
```

The raw values pass through the schema before `use`, so `env` carries typed,
validated values; coercion happens in `use`. The merged result passes the
existing settings validation (`snapshotConfig` and the locale, logger, and
timezone checks). `createApplication` keeps its options argument; the config
module's merged settings override them, so options supply defaults that the
adapter's mapped values replace. The merge is a deep merge: export the helper
from `@efkit/utils` (es-toolkit's merge is already a utils dependency) and
reuse it wherever another module hand-rolls a deep merge. A failing adapter
load or schema failure fails startup during init, like any provider, and
never produces silently empty settings. The implementation may combine
`UseLayer` providers with the adapter pattern; the decorator owns the shape,
not the plumbing.

**Module usage.** The config module carries `rootOnly` and `unique: true`
from the module config policy (item 36), so no application can declare two
competing config modules.

**Placement.** The `ConfigAdapter` contract, the builtin Dotenv adapter, and
the `@UseConfig` decorator live in core: configuration is root-level, and
core already owns `ApplicationConfig`. Platform secret managers (GCP Secrets
Manager, Azure Key Vault) are extensions under the clear-sign rule of item 33. `@efkit/config` stays development-only. Document the config service as a
core capability: a docs-site page beside the other capability pages covers
`ConfigService`, `ApplicationConfig`, module settings keys, and `@UseConfig`,
so configuration reads as part of the core story rather than an extension.

Test the builtin and custom adapters, the schema rejection path, merge
precedence (defaults overridden only by mapped keys), deep-merge behavior,
validation of merged values, adapter failure at startup, the options
override path, the `unique: true` sibling rejection, and module-scoped
`ConfigService` reads after init.

**Effect adoption.** Reuse `Context`, `Layer`, and `Effect` (in use) for the
provider, the raw-value Effect, and startup ordering, and `Schema` (in use)
for the optional config schema. No new Effect modules.

### 36. Module config policy

**Concept.** A module usage policy: `@Module({ unique: true })` makes a
module unique in its scope. It separates two kinds of duplication: logic and
meaning. Duplication in logic is a module that allows several uses but
manages its instances badly — same token declared per use, silent
last-wins — and must be fixed in the module's init. Duplication in meaning
is a module that is supposed to be single in its scope — there are no "many
CLIs" in an application — and is fixed declaratively by `unique: true`,
replacing ad hoc init checks. The check runs during init on the module's
identity within the scope, not on its options — two uses of the same module
class with different configurations are siblings today and become an init
failure:

```ts
@UseModule(ModuleA.configure(configA))
@UseModule(ModuleA.configure(configB)) // legal today; with unique: true on ModuleA, this fails
class DeepNestedModule {}
```

`unique` defaults to `false`, preserving current behavior. `rootOnly` stays
as it is and is enforced in `module-graph.ts`.

**Duplication in meaning.** Mark these modules of the packages that exist
now as `unique: true`: they are supposed to be single in their scope, and
`unique: true` replaces their ad hoc guards.

- `CliModule` and its `InvocationModule` — one command invocation handler
  per application; there are no "many CLIs".
- `LoggerModule` — one logger service per application; its init check that
  throws on more than one registration becomes the declarative rule.
- `HealthModule` — one health endpoint set; the unique rule subsumes its
  cross-module duplicate-service check.
- `ApiDocumentModule` — already `rootOnly: true`; `unique: true` also
  resolves its unchecked same-handler collision, because a second use cannot
  occur.
- The config module of item 35 — `rootOnly` and `unique: true`.
- `DispatcherModule` — `unique: true` under the shared-use exemption.
  `UseDispatcher` is its only composer and always uses `{ shared: true }`;
  its init merges the handlers of every use into one `Dispatcher` service, so
  any number of features coexist. The existing dispatcher tests prove it:
  two modules each using `@UseDispatcher({ handlers })` plus the root's own
  `@UseDispatcher({ handlers: [] })` all dispatch through one `Dispatcher`.
  A new capability that uses the dispatcher therefore works beside the
  existing ones: resolving `Dispatcher` and calling `dispatch(handler,
  input)` looks the handler up in that merged index and runs it through the
  shared `EventBus` as an event — the dispatcher is a typed facade over the
  one engine, not a second one. A non-shared second instance would collide
  on the `Dispatcher` token, which `unique: true` rejects.

`EventModule` stays non-unique: its composition is mixed — `UseEvents` adds
a non-shared use while `UseHttp`, messaging, tasks, and the CLI each compose
it `{ shared: true }` (`UseHttp` twice: request and route events) — so one
application holds several uses of the event engine by design, and the engine
collects them into one bus. Shared uses are exempt from the uniqueness
check: `unique: true` counts only non-shared sibling uses, because repeating
a `{ shared: true }` use is the module's designed multiplicity, not a
conflict.

`HttpModule` deliberately stays non-unique: an application may mount
several HTTP servers. `MessagingModule` and `TaskModule` stay open until
evidence shows whether one scope may host two consumers or schedulers.
`RequestModule` and `InvocationModule` take no configuration today (a plain
`@Module()` without `configure`); the policy keeps them unconfigurable, and
any module whose options shape is empty stays that way rather than gaining a
vacuous `configure`.

**ProviderModule.** `useLayer` does not run through `ProviderModule`: the
hook-level `useLayer` writes directly to the declaration queue
(`declaration-queue.ts`), and `ProviderModule` is only a declarative wrapper
whose init hook feeds the same queue. Per that split, delete
`ProviderModule` — every declaration goes through `useLayer` already, and the
wrapper is redundant. Its public export from core is a breaking removal;
carry it through the release notes rather than keeping an alias.

**Duplication in logic.** One instance per module class with uses as
registrations means every init hook must be rechecked against one rule: a
module may declare each service token once across all its uses. Registering
the same token per use is a collision; distinct tokens per use are the
pattern. The audit of the modules that exist today finds no open logic gaps
after the meaning fixes above: `EventModule`, `DispatcherModule`,
`HttpModule`, `RpcModule`, and `CliModule` merge their uses into one plan,
index, or server group, and `MessagingModule` and `TaskModule` register
per-use tokens with duplicate-adapter checks. The init lifecycle needs no
split into config and register stages: init can only declare providers and
read settings, while providers resolve at start in dependency order, so
neither ordering hazard — a config step using a service, or a service reading
config before it registers — can materialize. A config step that uses a
service is itself a provider factory resolved at start; a service reads
config inside its own factory. Config deciding which services to register
stays a plain init-time settings read. Keep one init hook and let each
module order its own work; the audit, not a second stage, is the task.

**Build.** Validate `unique` like `rootOnly`: a boolean, defaulting to
`false`. Detect sibling uses while the module graph is composed during init
and fail with the module identity, so the error names the module and the
scope that used it twice. Keep the check independent of options — a
`configured` module use counts by its module class. Do not count a nested use
inside another module's graph as a sibling.

Test the sibling rejection, the configured-use rejection, shared uses exempt
from the uniqueness check, nested uses remaining legal, the `rootOnly`
interaction, the existing multi-server HTTP case staying legal, and the
same-token-per-use collision audit across module init hooks.

## Milestone 4: File and change-tracking modules

### 21. Thumbnail generator module

**Concept.** A prebuilt module uses the upload module and a Sharp converter
adapter to generate a thumbnail from an image, requested dimensions, and crop
mode, returning WebP by default with appropriate cache headers.

**Build.** Configure supported input and output file types and thumbnail
options through `UseThumbnailConverter`. The shorthand composes the upload
route, storage, converter adapter, middleware, and response declaration so
applications do not wire them separately. Validate the image and transformation
options, generate the thumbnail as `image/webp` unless the caller requests
another configured type, and return the image with cache headers that
reflect its source and transformation. Test dimensions, crop modes, the
default WebP output, configured output types, invalid inputs, and cache
behavior.

**Effect adoption.** Reuse `HttpServerResponse` (in use) for the image
response and cache headers.

```ts
declare const uploadOptions: UploadOptions & LocalFileStorageAdapterOptions;
declare const imageConverterOptions: ImageConverterAdapterOptions;

@Module()
@UseThumbnailConverter({ uploads: uploadOptions, converter: imageConverterOptions })
class AppModule {}
```

The underlying composition on a root module is:

```ts
@Middleware()
class ConverterMiddleware {
  @OnStage(UploadLifecycle, "response")
  *uploaded(ctx: UploadContext) {
    const converter = yield* serviceKey(Converter);
    ctx.stream = converter
      .convert(ctx.uploaded.filePath, "image/webp")
      .resize(ctx.payload.resize)
      .crop(ctx.payload.crop);
    // Write the stream to the HTTP response.
  }
}

@Module({ rootOnly: true })
@UseLayer({ token: Converter, use: ImageAdapter })
@UseLayer({
  token: UploadStorage,
  *use() {
    return new LocalFileStorageAdapter({ path: "/tmp/uploads" });
  },
})
@UseUpload("/uploads", {
  field: "files",
  maxFileSize: 1_000_000,
  allowedMimeTypes: [],
  middleware: [ConverterMiddleware],
  adapter: UploadStorage,
})
@Response(Model, { status: 200, contentType: "image/webp" })
class ThumbnailConverterModule {}
```

### 22. PDF generator module

**Concept.** A prebuilt module uses the upload module and a converter adapter
to accept a document and return a PDF.

**Build.** Configure supported input and output file types and adapter-specific
options. Define the supported document input and rendering approach, then
generate PDF output and surface input and rendering errors.

**Effect adoption.** Review the tracker when choosing the document format and
renderer.

```ts
@Module({ rootOnly: true })
@UseLayer({ token: Converter, use: PdfAdapter })
@UseLayer({
  token: UploadStorage,
  *use() {
    return new LocalFileStorageAdapter({ path: "/tmp/uploads" });
  },
})
@UseUpload("/uploads", {
  field: "files",
  maxFileSize: 1_000_000,
  allowedMimeTypes: [],
  middleware: [ConverterMiddleware],
  adapter: UploadStorage,
})
@Response(Model, { status: 200, contentType: "application/pdf" })
class PdfConverterModule {}
```

### 25. Upload module

**Concept.** A prebuilt upload module registers an HTTP route and handles
multipart file uploads with a separate per-file lifecycle. Applications can
choose storage and attach middleware to name files and react to saved uploads.
The thumbnail and PDF converter modules use this module for uploads.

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
storage handler, then `uploaded` with the saved result, then `response` for
middleware that prepares the HTTP response. The initial name comes from the
multipart part and middleware can change it. Pass the selected name to the
storage adapter without treating an untrusted name as a filesystem path; local
storage must prevent traversal and collisions. Adapt the existing `UploadStorage`
contract for names without breaking existing `save(stream)` callers. Resolve the
configured adapter token from the declaring module; when no binding is supplied,
use local file storage in a trusted, configured directory. Do not expose local
filesystem paths in the HTTP response.

Keep the uploaded file and response stream available until the response is
consumed, with scoped cleanup on completion, failure, or interruption, including
failures in `uploaded`, `response`, and multipart processing. Preserve the
existing `MultipartUploads.process` behavior for its callers. Define the
response shape, including how multiple files contribute to it, and handling of
other multipart fields before implementation. Test the route, field selection,
middleware order and name changes, adapter selection, limits, MIME rejection,
stream lifetime, and cleanup.

**HTTP response decorator.** Change the HTTP
[`Response`](../packages/schema/src/events/http/response.ts) decorator to
support `@Response(Model, { status, contentType })`. `UseUpload` must apply a
module's response declaration to its generated handler, including the status
and content type, and return streamed content without JSON serialization.
Preserve existing `Response(status, model)` callers. Test both forms and
streamed responses from the upload route.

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
@UseLayer({
  token: UploadStorage,
  *use() {
    return new S3FileStorageAdapter(withConfig);
  },
})
@UseUpload("/uploads", {
  field: "files",
  maxFileSize: 1_000_000,
  allowedMimeTypes: [],
  middleware: [UploadMiddleware],
  adapter: UploadStorage,
})
class MyModule {}
```

For local storage, bind a configured adapter instead:

```ts
@Module()
@UseLayer({
  token: UploadStorage,
  *use() {
    return new LocalFileStorageAdapter({ path: "/tmp/uploads" });
  },
})
@UseUpload("/uploads", { adapter: UploadStorage })
class LocalUploadModule {}
```

**File conversion.** The thumbnail and PDF modules each use the
upload module with a separately bound `Converter` adapter. Configure supported
input file types, output file types, and adapter-specific options for each
converter. The configuration combines upload and storage-adapter options under
`uploads` and types `converter` for the selected adapter. Local file storage is
the usual upload adapter. A module can add its own options alongside these:

```ts
type FileConverterOptions<ConverterOption, UploadAdapterOption> = {
  uploads: UploadOptions & UploadAdapterOption;
  converter: ConverterOption;
};

type ThumbnailConverterOptions = FileConverterOptions<
  ImageConverterAdapterOptions,
  LocalFileStorageAdapterOptions
>;
type PdfConverterOptions = FileConverterOptions<
  PdfConverterAdapterOptions,
  LocalFileStorageAdapterOptions
>;
```

At the `UploadLifecycle` `response` stage, `ConverterMiddleware`
resolves the converter, converts the stored upload, and writes the resulting
stream to the HTTP response. Each converter module supplies its own middleware;
conversion does not require a method on the storage adapter.

Reject unsupported input or output types and surface conversion errors. Preserve
scoped cleanup and, for thumbnails, cache headers reflecting the source and
transformation. Verify adapter selection and configuration, input and output
validation, thumbnail dimensions and crop modes, conversion errors, streamed
response status and content type, cache behavior, and cleanup.

**Effect adoption.** Reuse `Stream`, `Scope`, and `HttpServerResponse` (in use)
for conversion streams, cleanup, and responses. Review the tracker when
choosing document formats and converters.

### 30. Change tracker module

**Concept.** Track changes to application-owned objects, inspect their
before/after values and patches, and notify registered handlers when named
change predicates match. A batch can combine changes to different entity types
and trigger a handler only when all of its declared events match in that batch.
Tracking and notification are explicit; the caller owns persistence and chooses
when to notify.

**Reuse.** The reference in `.references/change-tracker` separates portable
tracking and change-set logic from Nest integration. Reuse or copy its
framework-agnostic `Change`, `ChangeSet`, `EventChangeSets`, nested-proxy
utilities, event definitions, and relevant tests directly where their
dependencies and licensing allow. Adapt its external utility types and
JSON Patch dependency to the workspace rather than copying the Nest module,
discovery service, or event bus. Review the existing tests against the source
where they disagree.

**Tracking API.** `ChangeTrackerService.track(entity, { ignore? })` returns a
`Tracked<T>` working copy. Passing `null` starts a pending creation; `$create`
supplies the entity and its runtime type. The original and working values are
separate snapshots. Direct property, nested-object, and array mutations affect
the working copy, not the original. The tracked proxy provides:

| API                            | Purpose                                                                            |
| ------------------------------ | ---------------------------------------------------------------------------------- |
| `$merge(partial)`              | Deep-merge fields into the working copy.                                           |
| `$replace(path, value)`        | Replace an existing value at a typed JSON Pointer.                                 |
| `$add(path, value)`            | Add a property or array element at a typed JSON Pointer.                           |
| `$remove(path)`                | Remove a property or array element at a typed JSON Pointer.                        |
| `$create(entity)`              | Set the value of a pending creation.                                               |
| `$delete()`                    | Mark the entity deleted; later mutations fail.                                     |
| `$change` / `$isDirty`         | Inspect the underlying change and whether it has effective changes.                |
| `$snapshot()` / `$serialize()` | Read the current copy or serialize `{ op, before, after, patches }` for later use. |

Reject invalid state transitions and paths. Ignore paths and descendants in the
diff without discarding the values from the working copy; unchanged updates do
not notify. Do not notify a pending creation before `$create`.

`ChangeSet<T>` exposes `op`, `before`, `after`, and JSON Patch operations.
`has(path)` checks a path or descendant; `changedTo`, `changedFrom`, and
`transtition` compare typed values across snapshots. `toJson({ removedAs })` returns
changed fields, using `null` by default for removals and supporting `keep`
(`undefined`) and `omit`. Creation returns the full new object; deletion returns
`null`. Support reconstituting a change set from its serialized form. Preserve
the reference's create/delete semantics, ignored paths, nested changes, and
cache invalidation; define and validate the supported object values and JSON
Pointer escaping.

For example, given an existing user with an inactive status, an old email, and
a profile nickname:

```ts
const user = tracker.track(existingUser, { ignore: ["/updatedAt"] });
user.email = "new@example.com";
user.$merge({ profile: { city: "Tokyo" } });
user.$replace("/isActive", true);
user.$remove("/profile/nickname");

const snapshot = user.$snapshot();
const serialized = user.$serialize();
const change = new ChangeSet(serialized);
change.has("/profile");
change.changedFrom("/email", "old@example.com");
change.changedTo("/isActive", true);
change.transtition("/isActive", false, true);
change.toJson({ removedAs: "null" });
```

For an update, `toJson()` includes changed fields only; its default removal
mode emits `null`. For example, removing `profile.nickname` produces
`{ profile: { nickname: null } }`. The `keep` mode uses an explicitly present
`undefined`; `omit` leaves the removed field out. `has("/profile")` also
matches changes below that path. `changedTo` checks the value at the exact
changed path, while `changedFrom` checks its previous value when that path or
its descendants changed. On creation the previous entity is `null`; on deletion
the next entity is `null`.

Creation and deletion use the same tracked API:

```ts
const created = tracker.track<User>(null);
created.$create(new User("u1", "new@example.com"));
created.$serialize(); // create: before is null, after is the new user

const removed = tracker.track(existingUser);
removed.$delete();
removed.$serialize(); // delete: before is the original user, after is null
```

Tracking does not save either object. `$snapshot()` and `$serialize()` do not
reset the baseline; repeat notification of the same tracked change can fire the
same events again.

**Events and Efkit integration.** `createChangeEvent(Entity, predicate)`
creates a typed event token scoped to the entity class. `@OnChange(token)`
declares a handler for a matching event; multiple handlers may subscribe to one
token and a handler may declare multiple tokens, including with stacked
decorators. `@OnAllOf(a, b, ...)` takes at least two tokens and declares a
composite handler that runs once when every token matches in the same notify
batch. Its typed event collection supports `get(token)`, `has(token)`, `size`,
and `keys()`; `get` fails when a token is absent. Match tokens by entity type
and predicate. As in the reference, each token matches at most once per batch:
the first matching change supplies its change set. Separate calls never combine
their matches.

`ChangeHandler<T, C = unknown>` is a generic interface extending Efkit's
`EventHandler<ChangeContext<T, C>, void>`. Its event context exposes the typed
change set and caller-supplied context alongside the normal event metadata and
store. `CompositeChangeHandler<C = unknown>` uses the same event interface with
a context containing the typed event collection. Handlers return `void`, or a
Promise, generator, or Effect producing `void`, through Efkit's existing
invocation contract. The proposed context and interface shapes are:

```ts
interface ChangeContext<T, C = unknown> extends EventContext<IChangeSet<T>> {
  readonly change: IChangeSet<T>;
  readonly context: C;
}

interface ChangeHandler<T, C = unknown> extends EventHandler<ChangeContext<T, C>, void> {}

interface CompositeChangeContext<C = unknown> extends EventContext<IEventChangeSets> {
  readonly changes: IEventChangeSets;
  readonly context: C;
}

interface CompositeChangeHandler<C = unknown> extends EventHandler<
  CompositeChangeContext<C>,
  void
> {}
```

For individual events, `input` and `change` expose the matched change set.
For composites, `input` and `changes` expose the matched collection. `context`
is the caller's application data; `metadata` and `store` are the normal
per-event Efkit context.

`@UseChangeTracker({ handlers, middleware?, errorHandlers? })` explicitly
registers handlers in their owning module through `EventModule`. Each handler
runs as an event under a proposed `ChangeLifecycle` with `@Middleware()` and
`@OnStage(ChangeLifecycle, stage)`,
using the existing event engine, lifecycle scopes, error handling, and
owner-scoped DI rather than scanning global providers or adding a second event
engine. Fan out using the registered handler identities:
ordinary named event selection chooses one handler, so it cannot broadcast a
token to multiple subscribers. Keep the existing compiled event dispatch path
unchanged.

`notifyEffect(tracked, context)` snapshots the batch when its Effect runs;
`notify(tracked, context)` is the Promise-facing boundary adapter. Await
individual and composite handlers and route errors through the registered error
handlers while preserving the original failure. This intentionally replaces
the reference's fire-and-forget, logged-only failure behavior. Keep the
caller-supplied context and each batch's snapshots isolated across concurrent
notifications. Define handler ordering and cancellation before implementation.
Do not treat notification as a database transaction or assume persistence
succeeded.

**Expected usage.** The following names and options are sketches, not a final
API. The application defines change events and registers their handlers:

```ts
type AuditContext = { actor: string };

const UserEmailChanged = createChangeEvent(User, (change) => change.has("/email"));
const OrderCancelled = createChangeEvent(Order, (change) =>
  change.changedTo("/status", "cancelled"),
);

@OnChange(UserEmailChanged)
class EmailChanged implements ChangeHandler<User, AuditContext> {
  handle(context: ChangeContext<User, AuditContext>) {
    return auditEmailChange(context.context.actor, context.change.before, context.change.after);
  }
}

@OnAllOf(UserEmailChanged, OrderCancelled)
class EmailChangedAndOrderCancelled implements CompositeChangeHandler<AuditContext> {
  handle(context: CompositeChangeContext<AuditContext>) {
    return review(context.changes.get(UserEmailChanged), context.changes.get(OrderCancelled));
  }
}

class UpdateUser {
  *execute(original: User, order: Order, email: string, actor: string) {
    const tracker = yield* serviceKey(ChangeTrackerService);
    const user = tracker.track(original, { ignore: ["/updatedAt"] });
    const changedOrder = tracker.track(order);
    user.email = email;
    changedOrder.status = "cancelled";
    yield* tracker.notifyEffect([user, changedOrder], { actor });
  }
}

@Module()
@UseLayer(UpdateUser)
@UseChangeTracker({ handlers: [EmailChanged, EmailChangedAndOrderCancelled] })
class OrdersModule {}
```

The application service tracks both entities and notifies them in one batch.
When both predicates match, `EmailChanged` receives the user change and
`EmailChangedAndOrderCancelled` receives both typed change sets. The caller
chooses whether to persist their snapshots before notification. A notification
failure is observable by the caller; it does not automatically roll back an
already committed database change.

Test create, update and delete; nested mutations, escaped paths, arrays,
ignored paths and serialization; multiple handlers, first match per token,
cross-entity composites, batch isolation, failures, interruption, and cleanup.
Benchmark if the implementation changes shared dispatch or lifecycle code.

**Effect adoption.** Reuse `Effect`, `Equal`, and `Scope` (in use) for
execution, structural comparison where its semantics match, and cleanup.
Evaluate `Differ` (undecided) against the reference's JSON Patch behavior before
choosing a diff implementation or adding a dependency.

### 31. State machine module

**Concept.** A state machine for an entity field validates a command before
mutation and stamps the field after the command's guard passes. Machines work
on Change Tracker working copies, and the transition itself is a change:
`{ from, to }` compiles into a change event, so the machine's dispatch is
guard, change, notify — and its handlers are ordinary `@OnChange` handlers
running through the existing event engine. The module adds no execution
engine and no handler mechanism of its own.

**Machine definition.** `defineStateMachine(Entity, field, transitions)`
compiles a stateless machine from a plain spec. The field is a JSON Pointer
naming the entity's state field. Each command is a keyed transition with its
legal source states, target state, and an optional pure guard.

```ts
const orderFlow = defineStateMachine(Order, "/status", {
  submit: { from: "draft", to: "pending" },
  pay: { from: "pending", to: "paid", guard: (order, input) => order.reserved >= input.amount },
  cancel: { from: ["pending", "paid"], to: "cancelled", guard: (order) => !order.shipped },
  complete: { from: "paid", to: "completed" },
});
```

A guard is a pure synchronous predicate `(entity, input) => boolean`: no
services, no async work, no writes. Its signature enforces the split: anything
needing dependencies or effects belongs in a change handler. Guards may
compare any entity fields against command input, not only the state field.

**Compiled events.** At init, each transition's `{ from, to }` pair becomes a
change event exactly as `createChangeEvent` defines one: the machine generates
a token per command whose predicate matches
`transtition(field, from, to)`. The machine exposes these tokens
(`orderFlow.pay`, `orderFlow.cancel`, ...), so every transition is observable
and verifiable through the Change Tracker without a second event vocabulary.

**Dispatch.** The machine is a service resolved with `serviceKey`. Its single
dispatch path takes the command as a string literal union and the per-command
input as a discriminated type, so command typos fail the build. The entity is
the caller's tracked working copy.

```ts
const flow = yield * serviceKey(orderFlow);
yield * flow.transition("pay", tracked, { amount: 100 });
```

Each dispatch runs four steps: 1) verify the current state with `Equal.equals`
against the command's `from` values and run the guard; 2) write `to` on the
tracked working copy, making the change; 3) notify the tracked change, passing
the command input as the notify context; 4) the machine's registered handlers
run. Steps 2 through 4 are the Change Tracker's mechanism — the machine calls
its notify effect, not a parallel dispatch. A guard or state failure precedes
all mutation and leaves the tracked copy untouched, surfacing as
`UnknownCommand`, `IllegalTransition`, or `GuardRejected` through the
enclosing event's error handlers.

**Handlers.** A machine-scoped handler is a change handler on the compiled
token: `@OnChange(orderFlow.pay)` declares a `ChangeHandler<Order, PayData>`
whose context exposes the typed change set and the command input as the
caller context. Multiple handlers may subscribe to one token, and `@OnAllOf`
composites may combine several transitions. Register them with
`@UseStateMachine({ handlers })`.

```ts
const OrderPaid = orderFlow.pay;

@OnChange(OrderPaid)
class ChargePayments implements ChangeHandler<Order, { amount: number }> {
  constructor(readonly payments: PaymentService) {}
  handle(context: ChangeContext<Order, { amount: number }>) {
    return this.payments.charge(context.change.after.id, context.context.amount);
  }
}
```

The handler reacts to the notified change like any `@OnChange` handler:
external effects and cross-aggregate work run here, while derived-field writes
on the subject stay with the caller's tracked copy.

**Registration split.** The machine and the tracker register two disjoint
handler sets. `@UseStateMachine({ machines: [orderFlow], handlers: [
ChargePayments] })` registers the machine and its compiled events, and
depends on the Change Tracker module for its machinery — track, change sets,
fan-out identity, and the Change Lifecycle — without joining the tracker's
public registration. A dispatched transition notifies only the machine's own
handler set; `@UseChangeTracker({ handlers })` handlers observe only the
changes the caller notifies through the tracker.

```ts
@Module()
@UseStateMachine({ machines: [orderFlow], handlers: [ChargePayments] })
@UseChangeTracker({ handlers: [OrderAudit] })
class OrdersModule {}
```

The split is truthfulness, not convenience: a change set records the
`from` to `to` pair, not the guard's verdict, and the verifier replays only
pairs. A tracker handler fires on any notified pair, guarded or not — the
caller may track, mutate `/status` directly, and notify, and the tracker
handler must observe it. A machine handler runs only after its guard passed
inside dispatch, so process work such as charging is bound to the verdict.
That is the difference between the options: machine handlers trigger only
for dispatched, guarded transitions; tracker handlers trigger for any change
the caller notifies, whatever produced it.

**Entity consistency.** One entity's changes stay consistent: the tracked
working copy is mutated only by its dispatch, never by concurrent handlers.
`transition` awaits its notify effect, and notify awaits individual and
composite handlers per item 30, so a dispatch returns only after its fan-out
completes — no second transition and no handler can interleave with the same
Order copy while the first batch's handlers are running. Within a batch, the
machine's state write is the only `/status` write: handlers react to the
frozen change set and never write the subject, so the change set notified is
exactly the change made. Chained transitions on one entity are therefore a
strict sequence of batches. Reentrant dispatch on the same tracked copy from
inside a handler is rejected as `ReentrantTransition`: a handler needing a
follow-up transition on the same entity must run it on a fresh tracked copy
in its own notify batch. Handler ordering within one batch follows item 30's
defined order, which must be fixed before implementation.

**Scope rules.** A machine decides about one subject: the entity owning the
state field. Guards and handlers may read other entities through injected
services or command input, but must not write them outside the Change Tracker
channel — such writes would be invisible to change events and the verifier.
Cross-aggregate work is `@OnChange` reactions on the same notify batch. The
machine is not a workflow orchestrator: a transition belongs to an entity's
machine only when the guard's evidence comes from the subject's own fields. If
a flow still reads completely without the subject's state — payment approval
followed by inventory reservation, with the status a mere stamp — model it as
change-event reactions, not as that entity's state machine.

**Verification.** The compiled tokens already define the legal pairs, so
dispatch produces only graph-legal notified changes. With `verify: true`,
`@UseStateMachine` installs an internal middleware on the Change Lifecycle
that rejects a notify batch containing a state-field change whose
`transtition(field, from, to)` pair matches no declared transition, catching
mutations that bypass dispatch; failures route through the change event's
error handlers. Guards are not replayed at notify time, so the guarantee is
honest: every notified state change is graph-legal, and guards are enforced at
dispatch time. A pure `verifyChange(changes, machines)` helper exports the
same check for callers that do not notify. `@efkit/state-machine` depends on
`@efkit/change-tracker`; build it after item 30 fixes the Change Lifecycle
stage names.

**Failure semantics.** The machine guarantees exactly one atomic result: the
subject's state write follows a successful guard. Three failure zones have
distinct owners: subject writes roll back by discarding the working copy; a
handler's external effects are its own composition to compensate; notify-time
reaction failures after a committed save do not roll it back, per the
tracker's semantics.

Test pure guards and predicates, guard rejection leaving the copy untouched,
compiled event matching, handler fan-out and composites, multiple source
states, error identities, sync/async/generator/Effect handlers, chained
transition ordering, reentrant dispatch rejection, the verifier's legal and
illegal pairs, and batch isolation.

**Effect adoption.** Reuse `Equal` (in use) for state comparison and the
Change Tracker's notify effect for dispatch. No new Effect modules.

## Milestone 5: Gateway and serverless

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
