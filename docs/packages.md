# Packages

> For contributors looking for the package or file that owns something. Kind: reference.

One entry per workspace package and application, each with `Purpose`, `Band`, `Entrypoints`,
`Key files`, `Exports` and `Tests`. Packages are titled by name and applications by directory.
`Exports` names what an application imports from each entrypoint; the full list is in the
entrypoint's own file. Bands are described in [architecture.md](./architecture.md#package-layers).
Terms follow [GLOSSARY.md](../GLOSSARY.md).

## @efkit/utils

Purpose: framework-free typed tokens, decorator composition and target resolution,
string helpers, the pure API request builder, message codecs, and shared types. It has no
Efkit, Effect, or Node runtime dependency.

Band: Foundations

Entrypoints: `.`.

Key files:

- `packages/core/utils/src/index.ts` exports the public surface.
- `packages/core/utils/src/lib/create-token.ts` creates typed Symbol tokens.
- `packages/core/utils/src/lib/apply-decorators.ts` applies decorators left to right.
- `packages/core/utils/src/lib/resolve-decorator-target.ts` resolves class and method targets.
- `packages/core/utils/src/codecs/json.ts` implements the shared strict JSON message codec.
- `packages/core/utils/src/lib/deep-merge.ts` merges settings without changing either input.
- `packages/core/utils/src/lib/create-api.ts` is `createApi<Paths>()`: it expands `{name}` path templates with URL encoding, turns unused parameters into OpenAPI form-style query values, merges headers and carries bodies as plain data, returning relative `ApiRequest` descriptors. `packages/core/utils/src/lib/is-api-request.ts` is `isApiRequest`, which identifies descriptors created by `createApi` without adding properties to them. `packages/core/utils/src/types/api.ts` declares `ApiRequest`, `ApiOperation`, `ApiMethod`, `ApiCallOptions`, `PathsWithMethod`, `ApiOperationOf`, `ApiSuccess`, `ApiFailure`, `ApiErrorShape`, `ApiArguments`, `ApiResult` and `Api`.

Exports: `applyDecorators`, `createApi`, `createToken`, `deepMerge`, `format`, `isApiRequest`, `resolveDecoratorTarget`, `slugify`, `JsonMessageCodec`, the decorator, token and messaging codec types, and the API request types.

Tests: `packages/core/utils/test`; `packages/extensions/client/test/codecs.test.ts` verifies the compatibility re-export.

## @efkit/core

Purpose: module composition, DI, metadata, resource scopes, and isolated lifecycles. Core is the mechanism layer that capability packages build on.

Band: Foundations

Entrypoints: `.`, `./contracts`, `./extension`, `./runtime`.

Key files:

- `packages/core/core/src/decorators/module.ts` declares `@Module`.
- `packages/core/core/src/decorators/use-module.ts` and `packages/core/core/src/decorators/use-layer.ts` declare composition and providers.
- `packages/core/core/src/metadata/declarations.ts` owns declaration storage and revision snapshots, and `packages/core/core/src/services/metadata-registry.ts` is the per-application registry.
- `packages/core/core/src/metadata/documentation.ts` holds the declaration keys more than one package reads: `operation`, `payload` and `responses`.
- `packages/core/core/src/services/effect-di-container.ts` is the `DIContainer` the runtime attaches, and `packages/core/core/src/services/effect-runtime-session.ts` holds and resolves its bindings.
- `packages/core/core/src/services/effect-runtime-resources.ts` plans and acquires providers in the application scope.
- `packages/core/core/src/decorators/use-config.ts` declares `@UseConfig` on the root, `packages/core/core/src/modules/config.module.ts` carries its declaration, and `packages/core/core/src/configuration/resolve-settings.ts` loads, validates and derives the settings at bootstrap. `packages/core/core/src/contracts/abstracts/config-adapter.ts`, `packages/core/core/src/services/dotenv-config-adapter.ts` and `packages/core/core/src/services/loaded-config.ts` hold the adapter contract, the builtin adapter and the values a `use` generator reads.
- `packages/core/core/src/services/effect-operation-scope.ts` is the default `OperationScope`, the boundary of a request-provider operation.
- `packages/core/core/src/services/effect-lifecycle-runner.ts` and `packages/core/core/src/services/lifecycle-store.ts` own isolated execution.
- `packages/core/core/src/runtime/create-module-runtime.ts`, `packages/core/core/src/runtime/compile-lifecycle.ts`, and `packages/core/core/src/runtime/run-lifecycle.ts` own composition and execution.
- `packages/core/core/src/runtime/invoke.ts` normalizes hook and handler results.
- `packages/core/core/src/runtime/service-key.ts` exports `serviceKey`, and `packages/core/core/src/runtime/service-bindings.ts` holds the class services bound to Efkit-constructed instances.
- `packages/core/core/src/providers/create-provider-plan.ts` reads method bindings and `serviceKey` facts and binds their values when a class is constructed.

Exports: from `.`: `Module`, `UseModule`, `UseLayer`, `ModuleInfo`, `ConfigService` (`SettingsService`), `DIContainer`, `OperationScope`, `documentation`, `ModuleEffectContext`, `MetadataRegistry`, `SetMetadata`, `GetMetadata`, `invoke`, `serviceKey`, `createModuleRuntime` (`createModuleCoordinator`), `runLifecycle`, `moduleLayer`, `CurrentLifecycle`, `LoggingService`, `ApplicationConfig`, `UseConfig`, `ConfigAdapter`, `DotenvConfigAdapter`, `LoadedConfig`, and the core types. `./extension` adds `metadata`, `createDecorator`, `lazy`, `resolveAdapter`, `BackgroundWork`, `ApplicationReadiness` and the adapter types. `./runtime` adds `snapshotConfig`, `inspectModuleGraph`, `prepareTrace` and `CurrentLifecycleContext`. `./contracts` holds the abstract contracts and their types.

Tests: `packages/core/core/test`.

## @efkit/event-bus

Purpose: the standalone, browser-safe event bus engine: dispatch, event matching and ordering, lifecycle execution, middleware hooks, error routes, execution budgets, and stop/drain/close. It needs no `EventModule`, application or module graph.

Band: Foundations

Entrypoints: `.`.

Key files:

- `packages/core/event-bus/src/services/event-bus.ts` owns dispatch, selection, error dispatch, execution budgets and pending drain/close.
- `packages/core/event-bus/src/events/create-bus.ts` is `createBus(lifecycle, options)`: it builds a bus from decorated handler, middleware and error-handler classes without `EventModule`; each bus owns the instances it creates. `packages/core/event-bus/src/events/build-event-bus.ts` builds a bus from a route plan and resolved instances, as `@efkit/events` does for `EventModule`; `prepare-event-bus.ts` is its internal constructor seam.
- `packages/core/event-bus/src/services/create-lifecycle-runner.ts` is `createLifecycleRunner()`, the runner a standalone bus uses when none is supplied.
- `packages/core/event-bus/src/events/dispatch-event.ts` builds the CloudEvent every dispatch executes, exposed as `context.event`. `event-pattern.ts`, `parse-event-pattern.ts`, `pattern-group.ts`, `matches-event.ts`, `ordered.ts`, `event-name.ts` and `event-prefix.ts` own matching, ordering and event identity. `apply-deadline.ts`, `current-deadline.ts`, `to-budget.ts` and `errors/event-timeout-error.ts` own execution budgets.
- `packages/core/event-bus/src/decorators/on.ts`, `on-error.ts`, `on-stage.ts` and `middleware.ts` declare dispatch, error and middleware metadata; `packages/core/event-bus/src/metadata/metadata-keys.ts` holds `eventMetadata`; `packages/core/event-bus/src/events/methods-for.ts` reads a middleware class's stage methods. `types/events.ts` and `types/cloudevent.ts` hold the shared event and `CloudEvent` types.

Exports: `EventBus`, `createBus`, `buildEventBus`, `createLifecycleRunner`, `On`, `OnError`, `OnStage`, `Middleware`, `eventMetadata`, `eventName`, `eventPrefix`, `EventPriority`, `AnyLifecycle`, `EventTimeoutError`, `parseEventPattern`, `patternGroup`, `ordered`, `methodsFor`, `toBudget`, the event types and the `CloudEvent` type.

Tests: `packages/core/event-bus/test`; `browser.test.ts` runs in jsdom and `browser-bundle.test.ts` bundles the package for the browser.

## @efkit/app

Purpose: scoped Effect application creation and startup and shutdown policy.

Band: Host

Entrypoints: `.`.

Key files:

- `packages/core/app/src/bootstrap/prepare-application.ts` snapshots the declarations and settings and creates the runtime.
- `packages/core/app/src/bootstrap/create-application.ts` builds the complete application program.
- `packages/core/app/src/services/application-runtime.ts` owns application state and lifecycle execution.

Exports: from `.`: `createApplication`, `ApplicationConfig`, and the `ApplicationOptions` type.

Tests: `packages/core/app/test`.

## @efkit/events

Purpose: the `EventModule` integration of the event bus: handler, middleware and error-handler registration, route planning and lifecycle selection, the typed `Dispatcher`, the CloudEvents codec and schema, and transport-facing helpers. It consumes `@efkit/event-bus` and re-exports the standalone engine, decorators and shared types for compatibility.

Band: Capabilities

Entrypoints: `.`, `./chain`.

Key files:

- `packages/core/events/src/event.module.ts` registers handlers and lifecycles, builds the bus through `buildEventBus` from `@efkit/event-bus`, and stops and drains it on shutdown.
- `packages/core/events/src/services/dispatcher.ts` wraps the bus for typed, schema-validated local dispatch of a handler given as its class or as its declared event name; `packages/core/events/src/dispatcher.module.ts` indexes the registered handlers by that name and rejects one name declared twice; `packages/core/events/src/decorators/use-dispatcher.ts` registers handler classes marked `@Action` and `{ handler, schema }` pairs.
- `packages/core/events/src/events/configure-events.ts` builds the bus plan from module registrations. `route-descriptors.ts` selects the middleware hooks of each handler's stages; `lifecycles.ts`, `error-routes-plan.ts`, `middleware-catalog.ts` and `middleware-replacements.ts` own module lifecycle, error-route and middleware planning.
- `packages/core/events/src/events/message-lifecycle.ts` and `dispatcher-lifecycle.ts` declare the message and dispatcher lifecycles.
- `packages/core/events/src/events/cloud-event-codec.ts` and `cloud-event-schema.ts` own the CloudEvents 1.0 envelope: the structured and binary codec and the schema. `event-prefix-from-config.ts` and `parse-event-type.ts` derive the `com.<app.name>` prefix from the application config and split a wire `type`; `event-routing-key.ts` derives a transport routing key. The `CloudEvent` type is re-exported from `@efkit/event-bus`.
- `packages/core/events/src/decorators/action.ts` (`@Action(Message)`: the event named by a `Schema.TaggedClass` message's tag, with the class as its schema), `use-events.ts`, `use-middleware.ts` and `use-dispatcher.ts` declare module, handler and dispatcher registration. `@On`, `@OnError`, `@OnStage`, `@Middleware` and `eventMetadata` are re-exported from `@efkit/event-bus`.

Exports: `EventBus` (`EventDispatcher`), `Dispatcher`, `DispatcherLifecycle`, `UseDispatcher`, `EventModule`, `MessageLifecycle`, `On`, `Action`, `OnError`, `OnStage`, `Middleware`, `UseEvents`, `UseMiddleware`, `EventPriority`, `AnyLifecycle`, `EventTimeoutError`, `eventMetadata`, `eventName`, `eventRoutingKey`, `CloudEventCodec`, `CloudEventSchema`, `eventPrefix`, `eventPrefixFromConfig`, `parseEventType`, `patternGroup`, `parseEventPattern`, the `EventStore` and `DispatchState` type aliases, and the event types. `EventBus`, the shared decorators, metadata and helpers are re-exported from `@efkit/event-bus`. `./chain` exports `createChainHandler`.

Tests: `packages/core/events/test`.

## @efkit/compiler

Purpose: tsrs `serviceKey` analysis, generated class facts, and TypeScript emission through a tsdown or Rolldown plugin.

Band: Tooling

Entrypoints: `.`.

Key files:

- `packages/core/compiler/src/compiler/efkit-compiler.ts` wraps the plugin.
- `packages/core/compiler/src/compiler/tsrs-analyzer.ts` resolves the canonical `serviceKey` export of `@efkit/core` and analyzes class methods.
- `packages/core/compiler/src/compiler/service-access.ts` finds the `serviceKey` calls, tokens and receiver edits of each class's instance methods.
- `packages/core/compiler/src/compiler/injection-plugin.ts` and `packages/core/compiler/src/compiler/injection-edits.ts` generate wiring.
- `packages/core/compiler/src/compiler/tsrs-transform.ts` lowers TypeScript and decorators without service-key analysis; `tsdown.config.ts` and `vitest.config.ts` use it alone.

Exports: `efkitCompiler`, `tsrsTransform`, and the `CompilerOptions` type.

Tests: `packages/core/compiler/test`.

## @efkit/oxlint-plugin

Purpose: export structure and clean-architecture boundary enforcement.

Band: Tooling

Entrypoints: `.`.

Key files:

- `packages/core/oxlint-plugin/src/plugins/plugin.ts` registers the rules.
- `packages/core/oxlint-plugin/src/rules/architecture.ts`, `packages/core/oxlint-plugin/src/rules/clean-architecture.ts`, `packages/core/oxlint-plugin/src/rules/folder-convention.ts`, `packages/core/oxlint-plugin/src/rules/relative-module-imports.ts` and `packages/core/oxlint-plugin/src/rules/one-export-per-file.ts` implement the rules.
- `packages/core/oxlint-plugin/src/architecture/define-architecture.ts`, `packages/core/oxlint-plugin/src/architecture/check-dependency.ts`, and `packages/core/oxlint-plugin/src/architecture/resolve-import.ts` implement the policy engine.
- `packages/core/oxlint-plugin/src/contracts/consts/policy-schema.ts` declares the policy schema.

Exports: the default plugin, `defineArchitecture`, and the policy types.

Tests: `packages/core/oxlint-plugin/test`.

## @efkit/config

Purpose: development-only TypeScript and Oxlint profiles for packages, applications, and tooling.

Band: Tooling

Entrypoints: `./architecture`, `./ts-config.json`, `./ts-config.module.json`, `./ts-config.app.json`, `./ts-config.ripple.json`, `./ts-config.react.json`, `./ts-config.tooling.json`, `./oxlint`, `./oxlint/base`, `./oxlint/module`, `./oxlint/package`, `./oxlint/app`, `./oxlint/basic-modular`, `./oxlint/tooling`, `./oxlint/react`.

Key files:

- `packages/core/config/package.json` declares the exports.
- `packages/core/config/ts-config.json`, `packages/core/config/ts-config.module.json`, `packages/core/config/ts-config.app.json`, `packages/core/config/ts-config.ripple.json`, `packages/core/config/ts-config.react.json`, and `packages/core/config/ts-config.tooling.json` are the TypeScript profiles.
- `packages/core/config/oxlint.react.js` is the Oxlint preset of a React UI application, over `packages/core/config/oxlint.ui.js`.
- `packages/core/config/oxlint.js`, `packages/core/config/oxlint.module.js`, `packages/core/config/oxlint.app.js`, `packages/core/config/oxlint.basic-modular.js`, and `packages/core/config/oxlint.tooling.js` are the Oxlint presets.
- `packages/core/config/architecture.js` and `packages/core/config/architecture-package.js`, `packages/core/config/architecture-boundaries.js`, `packages/core/config/architecture-modules.js`, `packages/core/config/architecture-app.js`, `packages/core/config/architecture-basic-modular.js` hold Efkit architecture presets.

Exports: `./architecture` exports the functions `packageArchitecture`, `appBoundaries`, `cleanModules`, `appArchitecture`, `uiArchitecture` and `basicModular`. Each `./oxlint` entrypoint has a default export, the Oxlint config. The `./ts-config*.json` entrypoints are JSON profiles.

Tests: `packages/core/config/test`.

## @efkit/http

Purpose: transport-independent HTTP module and class route decorators over event dispatch.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/http/http/src/http.module.ts` registers HTTP handlers.
- `packages/http/http/src/features/plan-http.ts` and `packages/http/http/src/features/serve-http.ts` plan the routes in init and serve them in start.
- `packages/http/http/src/events/request-lifecycle.ts` declares `HttpRequestLifecycle`.
- `packages/http/http/src/events/request.module.ts` and `packages/http/http/src/events/dispatch-request.ts` prepare and run route dispatches.
- `packages/http/http/src/decorators/use-http.ts`, `packages/http/http/src/decorators/get.ts`, and the other method decorators declare routes.
- `packages/http/http/src/routing/register-handlers.ts` registers declared routes on Effect's `HttpRouter`.
- `packages/http/http/src/middleware/payload.ts` and `packages/http/http/src/middleware/response.ts` implement boundary middleware.

Exports: `HttpModule`, `HttpRequestLifecycle` (`RequestLifecycle`), `UseHttp`, `OnHttpError`, the HTTP method decorators (`Get`, `Post`, `Put`, `Patch`, `Delete`, `Head`, `Options`, `Trace`), `Query`, `Sse`, `FetchHandler`, `registeredRoutes`, `HttpCsrfMiddleware`, `HttpJwtBearerMiddleware`, `HttpPayloadMiddleware`, `HttpResponseMiddleware`, `HttpMiddlewareId`, `MultipartUploads`, `RecordExports`, `RecordImports`, `RecordImportRejected`, body parsers, upload contracts, `LocalFileStorage` and `FileStorage` re-exported from `@efkit/storage`, and the HTTP types.

Tests: `packages/http/http/test`.

## @efkit/storage

Purpose: scoped streaming storage and a local filesystem implementation.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/file-storage/storage/src/contracts/abstracts/file-storage.ts` declares the `FileStorage` contract.
- `packages/file-storage/storage/src/services/local-file-storage.ts` implements it for a local directory.

Exports: `FileStorage` and `LocalFileStorage`. HTTP re-exports both.

Tests: `packages/file-storage/storage/test` and `packages/http/http/test/upload.test.ts`.

## @efkit/health

Purpose: named service health reports, HTTP liveness, and readiness with an application-local registry.

Band: Capabilities

Entrypoints: `.`. See the [health README](../packages/observability/health/README.md).

Key files:

- `packages/observability/health/src/health.module.ts` merges the registrations and provides the registry, probes and controller.
- `packages/observability/health/src/decorators/use-health.ts` and `packages/observability/health/src/decorators/use-health-service.ts` declare the shorthands.
- `packages/observability/health/src/planning/service-checks.ts` plans one check per registered service.
- `packages/observability/health/src/services/health-registry.ts`, `packages/observability/health/src/services/health-controller.ts`, and `packages/observability/health/src/services/health-report.ts` hold the registry, the controller and the report.

Exports: `UseHealth`, `UseHealthService`, `HealthService`, `HealthController`, `HealthModule`, `HealthRegistry`, `HealthOptions`, `HealthProbes`, and the health report, probe, and options types.

Tests: `packages/observability/health/test`.

## @efkit/metric

Purpose: handler counters, duration histograms and in-flight gauges recorded with `effect/Metric` for any lifecycle.

Band: Capabilities

Entrypoints: `.`. See the [metric README](../packages/observability/metric/README.md).

Key files:

- `packages/observability/metric/src/decorators/metric.ts` validates a declaration and attaches the middleware once per handler.
- `packages/observability/metric/src/middleware/metric-middleware.ts` hooks every stage through `AnyLifecycle`.
- `packages/observability/metric/src/instruments/metric-instrument.ts` creates and updates the Effect metrics of one declaration.
- `packages/observability/metric/src/planning/metric-plan.ts` and `packages/observability/metric/src/planning/metric-run.ts` hold the per-handler plan and the per-execution measurement.

Exports: `Metric`, `MetricKind` and `MetricOptions`.

Tests: `packages/observability/metric/test`.

## @efkit/apidocs

Purpose: serve an application's OpenAPI, AsyncAPI, and custom documents through ordinary HTTP handlers.

Band: Extensions

Entrypoints: `.`, `./openapi`, and `./asyncapi`. See the [apidocs README](../packages/extensions/apidocs/README.md).

Key files:

- `packages/extensions/apidocs/src/api-document.module.ts` binds the configured adapters and handlers.
- `packages/extensions/apidocs/src/services/api-document-handler.ts` serves and caches serialized documents.

Exports: `UseDocumentsApi` and its contract types; `UseOpenApi` and `UseAsyncApi` from their respective subpaths.

Tests: `packages/extensions/apidocs/test`.

## @efkit/rest

Purpose: declare schema-backed REST resources and typed CRUD handlers using
the HTTP lifecycle. Register handlers with `UseHttp`.

Band: Extensions

Entrypoints: `.`. See [REST resource handlers](../packages/http/http/README.md#rest-resource-handlers).

Tests: `packages/extensions/rest/test` and `packages/extensions/schema-cli/test/rest-open-api.test.ts`.

## @efkit/upload

Purpose: the prebuilt upload route. `UseUpload` streams each multipart file of a field through `UploadLifecycle` into storage and answers with the stored files; every stage works on the request's files array.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/upload/src/decorators/use-upload.ts` is the `UseUpload` shorthand: it generates the POST route and the storage handler, registers both, and applies the response the module declares below it.
- `packages/extensions/upload/src/upload.module.ts` binds the adapter, the storage handler and a dispatcher for each declaring module, and connects the dispatcher to the event bus in start.
- `packages/extensions/upload/src/services/upload-route.ts` is the generated route's base: it runs `MultipartUploads` over the request and answers `201`, `400`, `413` or `415`.
- `packages/extensions/upload/src/services/upload-request.ts` is the storage `MultipartUploads` calls; it buffers the request's files and dispatches one `UploadLifecycle` event for the request scope.
- `packages/extensions/upload/src/services/local-upload-storage.ts` is the local adapter; `packages/extensions/upload/src/services/upload-storage.ts` adapts any `FileStorage`.
- `packages/extensions/upload/src/lib/file-name.ts` reduces an untrusted name to a plain file name.

Exports: `UseUpload`, `UploadModule`, `UploadLifecycle`, `UploadRoute`, `UploadStorageHandler`, `LocalUploadStorage`, and the upload types.

Tests: `packages/extensions/upload/test`.

## @efkit/change-tracker

Purpose: change tracking. `ChangeTrackerService` wraps an object in a working copy, diffs the copy against the original as a JSON Patch, and notifies the handlers whose change events matched.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/change-tracker/src/services/track.ts` is `track()`: the proxy that records every write of the working copy and exposes the `$` methods.
- `packages/extensions/change-tracker/src/services/change.ts` is `Change`: the original snapshot, the working copy and the cached patch between them.
- `packages/extensions/change-tracker/src/services/change-set.ts` is `ChangeSet`: the operation, the two snapshots and the queries a handler reads.
- `packages/extensions/change-tracker/src/lib/diff.ts` and `packages/extensions/change-tracker/src/lib/apply-in-place.ts` compute the JSON Patch and apply one operation where the copy stands.
- `packages/extensions/change-tracker/src/decorators/use-change-tracker.ts` is the `UseChangeTracker` shorthand: it registers the handlers through `EventModule` and `ChangeTrackerModule`.
- `packages/extensions/change-tracker/src/change-tracker.module.ts` binds the application's tracker and each tracker a registration names with a token, and connects them to the event bus in start.
- `packages/extensions/change-tracker/src/services/change-tracker.ts` is `ChangeTrackerService`: `track`, `notifyEffect`, and the sequential batch over the handler routes bound at start.

Exports: `ChangeTrackerService`, `ChangeTrackerModule`, `UseChangeTracker`, `createChangeEvent`, `OnChange`, `OnAllOf`, `Change`, `ChangeSet`, `EventChangeSets`, `ChangeLifecycle`, and the change-tracker types.

Tests: `packages/extensions/change-tracker/test`.

## @efkit/state-machine

Purpose: state machines. A definition turns a table of commands into a machine whose dispatch checks the state and a guard, writes the state field of a tracked copy, and notifies the registration's handlers of that transition.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/state-machine/src/decorators/define-state-machine.ts` is `defineStateMachine`: it compiles the commands and returns their token, with the event of each command.
- `packages/extensions/state-machine/src/services/compile-transitions.ts` validates a table and derives each command's states, guard and change event.
- `packages/extensions/state-machine/src/services/dispatch-transition.ts` runs one command: state, guard, write, notification of the transition alone.
- `packages/extensions/state-machine/src/services/verify-change.ts` is `verifyChange`: whether a notified change moved a state field along the declared commands.
- `packages/extensions/state-machine/src/middleware/verify-transitions.ts` is the `ChangeLifecycle` middleware that `verify: true` attaches to the module's tracker handlers.
- `packages/extensions/state-machine/src/decorators/use-state-machine.ts` is the `UseStateMachine` shorthand: it registers a machine and its handlers, on a tracker of their own.
- `packages/extensions/state-machine/src/state-machine.module.ts` builds each machine in the scope of the module that registered it.

Exports: `StateMachineModule`, `UseStateMachine`, `defineStateMachine`, `verifyChange`, `VerifyTransitions`, `UnknownCommand`, `IllegalTransition`, `GuardRejected`, `ReentrantTransition`, and the state-machine types.

Tests: `packages/extensions/state-machine/test`.

## @efkit/feature

Purpose: feature flags as typed services. A feature is a token that `Feature.enable` or `Feature.variant` declares, a module registers with `UseFeatures`, and a service reads with `featureKey` for the branch one adapter selects per operation.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/feature/src/services/feature.ts` is `Feature`: it checks a declaration and returns the feature's token, named by its key.
- `packages/extensions/feature/src/services/feature-declarations.ts` records what each feature token declares.
- `packages/extensions/feature/src/services/feature-providers.ts` builds the providers `UseFeatures` declares: a singleton per branch, the handoff that reads the adapter, and the feature's `request` provider that evaluates once per operation.
- `packages/extensions/feature/src/services/feature-subject.ts` projects the subject of a decision from the running lifecycle context.
- `packages/extensions/feature/src/feature-flags.module.ts` binds the application's one `FeatureFlagAdapter`, the contract of `packages/extensions/feature/src/contracts/abstracts/feature-flag-adapter.ts`.
- `packages/extensions/feature/src/adapters/database-feature-flags.ts` is `databaseFeatureFlags`: an adapter that answers from the flags of its `load` and reads again in the background once `refresh` has elapsed.
- `packages/extensions/feature/src/runtime/feature-key.ts` is `featureKey`, the `serviceKey` alias a read goes through.

Exports: `Feature`, `featureKey`, `UseFeatures`, `UseFeatureFlags`, `FeatureFlagsModule`, `FeatureFlagAdapter`, `databaseFeatureFlags`, and their option, subject and branch types.

Tests: `packages/extensions/feature/test`. `mikro-orm.test.ts` loads the flags an entity stores through `@efkit/mikro-orm`.

## @efkit/feature-launchdarkly

Purpose: the LaunchDarkly adapter of `@efkit/feature`, over `@launchdarkly/node-server-sdk`.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/feature-launchdarkly/src/services/launch-darkly.ts` is `launchDarkly`: the adapter definition whose provider creates the client, waits until it is initialized and closes it.
- `packages/extensions/feature-launchdarkly/src/services/launch-darkly-adapter.ts` is `LaunchDarklyAdapter`: it evaluates `variation(key, context, null)`.
- `packages/extensions/feature-launchdarkly/src/runtime/context.ts` builds the evaluation context, keyed by the actor, else by the event's chain.

Exports: `launchDarkly`, `LaunchDarklyAdapter`, `LaunchDarklyOptions`.

Tests: `packages/extensions/feature-launchdarkly/test`. `dev-server.integration.test.ts` runs the real client against `ldcli dev-server`, the local server the LaunchDarkly CLI ships.

## @efkit/feature-unleash

Purpose: the Unleash adapter of `@efkit/feature`, over `unleash-client`.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/feature-unleash/src/services/unleash.ts` is `unleash`: the adapter definition whose provider creates the client, waits until it has read its toggles and destroys it.
- `packages/extensions/feature-unleash/src/services/unleash-adapter.ts` is `UnleashAdapter`: it evaluates `getVariant(key, context)`.
- `packages/extensions/feature-unleash/src/runtime/context.ts` builds the evaluation context, keyed by the actor, else by the event's chain.

Exports: `unleash`, `UnleashAdapter`, `UnleashOptions`.

Tests: `packages/extensions/feature-unleash/test`. `unleash.integration.test.ts` runs the real client against a local Unleash API.

## @efkit/http-uws

Purpose: uWebSockets.js replacement for `NodeHttpServer`; it provides Effect's `HttpServer` without Efkit packages.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/http/http-uws/src/server/layer.ts` builds the transport Layer.
- `packages/http/http-uws/src/server/make-handler.ts` runs the served Effect HTTP application for each uWS request.
- `packages/http/http-uws/src/server/server-request.ts`, `packages/http/http-uws/src/server/request-body.ts`, `packages/http/http-uws/src/server/response-head.ts`, and `packages/http/http-uws/src/server/write-response.ts` own the request and response boundary.
- `packages/http/http-uws/src/server/websocket.ts` owns WebSocket upgrades.

Exports: `layer` and the `ServerOptions` type.

Tests: `packages/http/http-uws/test` (standalone transport) and `examples/example-uws/test` (Efkit integration).

## @efkit/client

Purpose: injectable outbound facades. `UseClient` registers a client definition or an adapter under a token and, with `middleware`, runs each call through `ClientLifecycle`. The messaging publishing abstractions live here.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/client/src/decorators/use-client.ts` declares `UseClient`.
- `packages/extensions/client/src/events/client-lifecycle.ts` declares `ClientLifecycle`, and `packages/extensions/client/src/events/client-call-handler.ts` is the call handler each registration subclasses.
- `packages/extensions/client/src/services/client-call.ts` binds a registration's calls to its handler, `packages/extensions/client/src/services/messaging-client.ts` builds the standard outbound facade, and `packages/extensions/client/src/services/intercept-messaging-client.ts` routes publications through the call lifecycle.

Exports: `UseClient`, `ClientLifecycle`, `messagingClient`,
`interceptMessagingClient`, the client and outbound messaging types, and the
shared codec exports re-exported from `@efkit/utils`.

Tests: `packages/extensions/client/test`.

## @efkit/client-fetch

Purpose: unopinionated outbound HTTP client: Effect's `HttpClient` over `fetch`, a raw `request` helper, and generic typed `request(ApiRequest)` execution with JSON or supplied response parsers.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/client-fetch/src/services/fetch-client.ts` builds the `FetchClient`: it keeps the `HttpClient` transport, prepends `baseUrl` only to relative URLs, merges default headers, applies timeout and scope-close aborts, runs `UseClient` middleware, exposes raw `request({ method, url, headers?, query?, body? })`, and executes `ApiRequest` descriptors from `@efkit/utils` with default JSON or a supplied parser.
- `packages/extensions/client-fetch/src/api/api-error.ts` is the runtime `ApiError` (`Schema.TaggedError` with `status`, `body` and the live `response`); typed request failures use `ApiErrorShape`/`ApiFailure` from `@efkit/utils`.
- `packages/extensions/client-fetch/src/middleware/oidc-auth.ts`, `packages/extensions/client-fetch/src/middleware/static-auth.ts`, and `packages/extensions/client-fetch/src/middleware/token-endpoint-auth.ts` are the auth middleware; `packages/extensions/client-fetch/src/auth/` holds their token handling.

Exports: `fetchClient`, `ApiError`, `OidcAuthMiddleware`, `StaticAuthMiddleware`, `TokenEndpointAuthMiddleware`, and the `FetchClient`, request, parser and auth types.

Tests: `packages/extensions/client-fetch/test`; `auth.integration.test.ts` runs with `pnpm test:integration`. OpenAPI `Paths` generation is tested with the CLI in `apps/efkit/test/openapi-paths.test.ts`.

## @efkit/client-grpc

Purpose: outbound unary gRPC client over `@grpc/grpc-js`, built on a generated client class.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/client-grpc/src/services/grpc-client.ts` builds the client definition.
- `packages/extensions/client-grpc/src/types/grpc.ts` declares the types.

Exports: `grpcClient` and the gRPC client types.

Tests: `packages/extensions/client-grpc/test`.

## @efkit/client-kafka

Purpose: the publishing side of Kafka. It never opens a consumer.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/client-kafka/src/services/kafka-client.ts` builds the publish-only adapter definition.
- `packages/extensions/client-kafka/src/services/kafka-client-adapter.ts` is the adapter that `@efkit/messaging-kafka` builds on.

Exports: `kafkaClient`, `KafkaClientAdapter`, and the Kafka client types.

Tests: `packages/extensions/client-kafka/test`.

## @efkit/client-mailer

Purpose: outbound delivery of subject/body drafts through a configured Nodemailer transport.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/client-mailer/src/services/mail-client.ts` creates the scoped adapter over `nodemailer.createTransport`.
- `packages/extensions/client-mailer/src/types/mailer.ts` declares draft, recipient, transport and result types.

Exports: `mailClient` and the mailer types.

Tests: `packages/extensions/client-mailer/test`.

## @efkit/client-storage

Purpose: outbound storage operations against an S3-compatible bucket, including local RustFS.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/client-storage/src/services/storage-client.ts` creates the scoped adapter and wraps calls in the client lifecycle.
- `packages/extensions/client-storage/src/services/s3-storage.ts` implements the S3 operations over `@aws-sdk/client-s3`.
- `packages/extensions/client-storage/src/types/storage.ts` declares the storage client, request and option types.

Exports: `storageClient` and the storage client types.

Tests: `packages/extensions/client-storage/test`.

## @efkit/rpc

Purpose: protocol-neutral RPC registration. `UseRpc` serves handlers through an `RpcAdapter`; registrations that select the same adapter token share one adapter and listener.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/rpc/rpc/src/decorators/use-rpc.ts` declares `UseRpc`.
- `packages/rpc/rpc/src/rpc.module.ts` groups registrations by adapter and starts each adapter's `serve`.
- `packages/rpc/rpc/src/events/lifecycle.ts` declares `RpcLifecycle`.
- `packages/rpc/rpc/src/services/server-provider.ts` builds a server adapter's provider, and `packages/rpc/rpc/src/services/host-calls.ts` runs calls that arrive from host callbacks.

Exports: `UseRpc`, `RpcModule`, `RpcLifecycle`, `rpcDeclarations`, `HostCalls`, `serverProvider`, and the RPC types.

Tests: `packages/rpc/rpc/test`.

## @efkit/rpc-grpc

Purpose: code-first unary and client-streaming gRPC handlers and protobuf export. `grpcServer()` returns an `RpcAdapterDefinition` for `UseRpc`; `UseGrpc` is the shorthand. Descriptors and wire codecs come from Effect's `effect/protobuf` (`ProtobufDescriptor`, `ProtobufDescriptorProto`, `ProtobufMessage`). `compilePlan` returns each RPC's `output` as a `ProtobufDescriptor.MessageDescriptor`.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/rpc/rpc-grpc/src/decorators/unary.ts`, `packages/rpc/rpc-grpc/src/decorators/stream.ts`, and `packages/rpc/rpc-grpc/src/decorators/use-grpc.ts` declare methods and the shorthand.
- `packages/rpc/rpc-grpc/src/services/grpc-server.ts` builds the adapter definition and `packages/rpc/rpc-grpc/src/services/grpc-adapter.ts` is the adapter.
- `packages/rpc/rpc-grpc/src/services/serve.ts`, `packages/rpc/rpc-grpc/src/services/unary-call.ts`, and `packages/rpc/rpc-grpc/src/services/stream-call.ts` own the listener and calls, with `packages/rpc/rpc-grpc/src/protobuf/encode-response.ts` encoding replies.
- `packages/rpc/rpc-grpc/src/protobuf/compile-plan.ts` resolves the plan and reads each RPC's `@Operation` documentation, `packages/rpc/rpc-grpc/src/protobuf/emit-proto.ts` emits each package's text and `FileDescriptorProto` from the same declarations, and `packages/rpc/rpc-grpc/src/protobuf/define-message.ts` validates message declarations.

Exports: `GrpcAdapter`, `grpcServer`, `UseGrpc`, `compilePlan`, `Unary`, `Stream`, `GrpcMiddlewareId`, `GrpcPayloadMiddleware`, `grpcDeclarations`, `defineMessage`, and the gRPC types.

Tests: no dedicated test directory.

## @efkit/renderer

Purpose: renderer contract and adapter registration.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/renderer/src/types/renderer.ts` declares the renderer contract.
- `packages/extensions/renderer/src/decorators/use-renderer.ts` registers a selected adapter.

Exports: `UseRenderer`, `Renderer`, and `UseRendererOptions`.

Tests: `packages/extensions/renderer-jsx/test`.

## @efkit/renderer-jsx

Purpose: HTML string rendering of Kita JSX, and email documents with their
Tailwind CSS written into style attributes.

Band: Extensions

Entrypoints: `.`, `./email`.

Key files:

- `packages/extensions/renderer-jsx/src/services/jsx-renderer.ts` calls a component and awaits its HTML, `packages/extensions/renderer-jsx/src/services/jsx-adapter.ts` builds the adapter definition, and `packages/extensions/renderer-jsx/src/lib/render-plain.ts` converts the HTML to plain text with `html-to-text`.
- `packages/extensions/renderer-jsx/src/email/components/` declares the email primitives.
- `packages/extensions/renderer-jsx/src/email/services/email-renderer.ts` renders a document and inlines its stylesheet, `packages/extensions/renderer-jsx/src/email/services/email-adapter.ts` and `packages/extensions/renderer-jsx/src/email/decorators/use-email-renderer.ts` register it, and `packages/extensions/renderer-jsx/src/email/runtime/stylesheet.ts` reads the CSS file its options name through Effect's `FileSystem`.
- `packages/extensions/renderer-jsx/src/email/lib/compile-css.ts` compiles the email stylesheet with Tailwind, `packages/extensions/renderer-jsx/src/email/lib/prepare-css.ts` resolves its variables and colors, and `packages/extensions/renderer-jsx/src/email/lib/inline-css.ts` matches its rules on elements and patches their start tags.

Exports: from `.`: `JsxRenderer`, `jsxRenderer` and `renderPlain`. `./email` exports
`EmailRenderer`, `emailRenderer`, `UseEmailRenderer`, the components `Html`,
`Head`, `Body`, `Font`, `Heading`, `Text`, `Button`, `Link`, `Img`, `Hr`,
`Section`, `Row`, `Column` and `Preview`, and their prop types.

Tests: `packages/extensions/renderer-jsx/test`.

## @efkit/graphql

Purpose: GraphQL operation declarations, schema compilation from those declarations, and RPC lifecycle dispatch against a prebuilt schema.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/graphql/graphql/src/decorators/graphql-operation.ts`, `packages/graphql/graphql/src/decorators/query.ts`, `packages/graphql/graphql/src/decorators/payload.ts`, and `packages/graphql/graphql/src/decorators/response.ts` declare operations.
- `packages/graphql/graphql/src/decorators/use-graphql.ts` registers handlers through RPC.
- `packages/graphql/graphql/src/services/compile-schema.ts` compiles the declared schemas into a GraphQL document.
- `packages/graphql/graphql/src/services/bind-schema.ts` binds schema fields to event dispatch.

Exports: `GraphqlOperation`, `Query`, `Payload`, `Response`, `UseGraphql`, `compileGraphqlSchema`, and GraphQL context types.

Tests: `packages/graphql/graphql/test`.

## @efkit/graphql-yoga

Purpose: scoped GraphQL Yoga RPC adapter.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/graphql/graphql-yoga/src/services/yoga.ts` builds the adapter definition.
- `packages/graphql/graphql-yoga/src/services/yoga-adapter.ts` is the adapter.

Exports: `yoga`, `YogaAdapter`, and `YogaOptions`.

Tests: `packages/graphql/graphql-yoga/test`.

## @efkit/graphql-apollo

Purpose: scoped Apollo Server RPC adapter.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/graphql/graphql-apollo/src/services/apollo.ts` builds the adapter definition.
- `packages/graphql/graphql-apollo/src/services/apollo-adapter.ts` is the adapter.

Exports: `apollo`, `ApolloAdapter`, and `ApolloOptions`.

Tests: `packages/graphql/graphql-yoga/test`.

## @efkit/rpc-trpc

Purpose: tRPC query and mutation handlers served through an Effect HTTP server.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/rpc/rpc-trpc/src/decorators/procedure.ts` declares `Procedure` as the `trpc:<type>.<name>` event, `packages/rpc/rpc-trpc/src/services/trpc-methods.ts` reads each procedure and its type back from that event and its schemas from `documentation`, and `packages/rpc/rpc-trpc/src/decorators/use-trpc.ts` is the shorthand for `UseRpc` with `trpcServer`.
- `packages/rpc/rpc-trpc/src/services/trpc-server.ts` builds the adapter definition and `packages/rpc/rpc-trpc/src/services/trpc-adapter.ts` is the adapter.
- `packages/rpc/rpc-trpc/src/services/trpc-methods.ts` lists the declared procedures, `packages/rpc/rpc-trpc/src/services/trpc-call.ts` builds one method's dispatch, and `packages/rpc/rpc-trpc/src/services/trpc-http-handlers.ts` builds the HTTP handlers that route requests to the adapter.

Exports: `UseTrpc`, `Procedure`, `TrpcAdapter`, `trpcServer`, `trpcMethods`, and the tRPC types.

Tests: `packages/rpc/rpc-trpc/test`.

## @efkit/rpc-jsonrpc

Purpose: JSON-RPC 2.0 method handlers served through an Effect HTTP server, with the OpenRPC document the declarations produce.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/rpc/rpc-jsonrpc/src/decorators/json-rpc-method.ts` declares `JsonRpcMethod` as the `jsonrpc:<name>` event, `packages/rpc/rpc-jsonrpc/src/services/json-rpc-methods.ts` reads each name back from that event and its schemas from `documentation`, and `packages/rpc/rpc-jsonrpc/src/decorators/use-json-rpc.ts` is the shorthand for `UseRpc` with `jsonRpcServer`.
- `packages/rpc/rpc-jsonrpc/src/services/json-rpc-server.ts` builds the adapter definition and `packages/rpc/rpc-jsonrpc/src/services/json-rpc-adapter.ts` is the adapter, which decodes and encodes through Effect's `RpcSerialization.jsonRpc`.
- `packages/rpc/rpc-jsonrpc/src/services/json-rpc-call.ts` builds one method's dispatch, `packages/rpc/rpc-jsonrpc/src/services/json-rpc-open-rpc.ts` builds the OpenRPC document with Effect's `OpenRpc`, and `packages/rpc/rpc-jsonrpc/src/services/json-rpc-http-handlers.ts` builds the HTTP handlers that route requests to the adapter.

Exports: `UseJsonRpc`, `JsonRpcMethod`, `JsonRpcAdapter`, `jsonRpcServer`, `jsonRpcMethods`, `jsonRpcOpenRpc`, and the JSON-RPC types.

Tests: `packages/rpc/rpc-jsonrpc/test`.

## @efkit/cli

Purpose: decorated commands with schema-backed flags and scoped event dispatch.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/cli/cli/src/cli.module.ts` registers commands.
- `packages/cli/cli/src/decorators/command.ts` and `packages/cli/cli/src/decorators/use-cli.ts` declare commands.
- `packages/cli/cli/src/events/invocation-lifecycle.ts` and `packages/cli/cli/src/events/command-lifecycle.ts` declare the two lifecycles.
- `packages/cli/cli/src/commands/bindings.ts`, `packages/cli/cli/src/commands/flags.ts`, and `packages/cli/cli/src/commands/run.ts` parse and run commands.
- `packages/cli/cli/src/middleware/payload.ts` and `packages/cli/cli/src/middleware/ids.ts` own the payload attachment.

Exports: `CliModule`, `Command`, `CliMiddlewareId`, `CliPayloadMiddleware`, `commandFlags`, `declarations`, `UseCli`, `CommandLifecycle`, `CliInvocationLifecycle`, `CliInvocation`, and the CLI types.

Tests: `packages/cli/cli/test`.

## @efkit/schema

Purpose: native Effect models, JSON Schema extraction, OpenAPI metadata, and per-transport payload and response decorators.

Band: Capabilities

Entrypoints: `.`, `./http`, `./ws`, `./messaging`, `./cli`, `./grpc`,
`./tasks`, `./trpc`, `./jsonrpc`, `./generators`.

Key files:

- `packages/schemas/schema/src/decorators/operation.ts` declares operation metadata.
- `packages/schemas/schema/src/payload/base-payload.ts` and `packages/schemas/schema/src/payload/base-response.ts` implement payload and response declaration.
- `packages/schemas/schema/src/schemas/to-json-schema.ts` extracts JSON Schema.
- `packages/schemas/schema/src/generators/` reads declarations and generates OpenAPI,
  AsyncAPI, protobuf, GraphQL SDL, tRPC OpenAPI, and JSON-RPC OpenRPC output.
- `packages/schemas/schema/src/events/http/payload.ts` and `packages/schemas/schema/src/events/http/response.ts` implement HTTP payload and response decorators.
- `packages/schemas/schema/src/events/grpc/payload.ts`, `packages/schemas/schema/src/events/grpc/response.ts`, and `packages/schemas/schema/src/events/grpc/schema-to-protobuf.ts` implement gRPC metadata.
- `packages/schemas/schema/src/events/trpc/payload.ts` and `packages/schemas/schema/src/events/trpc/response.ts` implement the tRPC payload and response declarations, and `packages/schemas/schema/src/events/jsonrpc/payload.ts` and `packages/schemas/schema/src/events/jsonrpc/response.ts` the JSON-RPC ones.
- `packages/schemas/schema/src/events/cli/payload.ts`, `packages/schemas/schema/src/events/ws/payload.ts`, `packages/schemas/schema/src/events/messaging/payload.ts`, and `packages/schemas/schema/src/events/tasks/payload.ts` implement the remaining transport payloads.

Exports: from `.`: `Model` and `decode`, re-exported from `effect/Schema` as `Class` and `decodeUnknownEffect`; `Operation`, `BasePayload`, `BaseResponse`, `schemaMetadata`, `toJsonSchema`, `toJsonSchemas`, `DocumentAdapter`, and the declaration types. `./http` exports `Payload`, `Response` and `HttpResponseSerializationMiddleware`; `./ws` exports `Payload` and `WsPayloadMiddleware`; `./messaging` exports `Payload` and `MessagingPayloadMiddleware`; `./grpc` exports `Payload`, `Response` and `schemaToProtobuf`; `./trpc` and `./jsonrpc` export `Payload` and `Response`; `./cli` and `./tasks` export `Payload`.

`./generators` exports the declaration readers, document converters, generator
objects, `httpOpenApiAdapter`, and their types.

Tests: `packages/schemas/schema/test` and the generator suites in `packages/extensions/schema-cli/test`.

## @efkit/retry

Purpose: named retry policies for Promise and Effect methods and standalone functions.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/resilience/retry/src/policies/decision.ts` and `packages/resilience/retry/src/policies/token.ts` define the policy model.
- `packages/resilience/retry/src/decorators/retry.ts` and `packages/resilience/retry/src/decorators/use-retry.ts` attach policies.
- `packages/resilience/retry/src/runtime/retry.ts` runs the retry.
- `packages/resilience/retry/src/lib/validate-options.ts` validates options.

Exports: `RetryPolicy`, `UseRetry`, `Retry`, `retry`, and the retry types.

Tests: `packages/resilience/retry/test`.

## @efkit/rate-limit

Purpose: handler-level rate limiting with Effect's `RateLimiter`.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/resilience/rate-limit/src/policy/rate-limit-policy.ts` creates a named policy.
- `packages/resilience/rate-limit/src/decorators/rate-limit.ts` attaches it to handlers.
- `packages/resilience/rate-limit/src/decorators/use-rate-limit.ts` registers quotas.
- `packages/resilience/rate-limit/src/decorators/use-rate-limiter.ts` provides the limiter.

Exports: `RateLimit`, `rateLimitPolicy`, `UseRateLimit`, `UseRateLimiter`, and the rate-limit types.

Tests: `packages/resilience/rate-limit/test`.

## @efkit/cache

Purpose: scoped named cache-aside policies and a bounded memory adapter.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/resilience/cache/src/decorators/use-cache.ts` registers policy providers.
- `packages/resilience/cache/src/decorators/cacheable.ts` binds policies to methods.
- `packages/resilience/cache/src/runtime/policy-handle.ts` manages scoped cache operations.
- `packages/resilience/cache/src/adapters/memory-backing.ts` provides bounded backing storage.

Exports: `UseCache`, `Cacheable`, `cache`, `memory`, `CacheError`, and the cache types.

Tests: `packages/resilience/cache/test`.

## @efkit/cache-redis

Purpose: adapt a host-supplied Effect Redis service to cache persistence.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/resilience/cache-redis/src/adapters/redis.ts` builds the Redis-backed cache adapter definition.

Exports: `redis`.

Tests: `packages/resilience/cache-redis/test`.

## @efkit/mikro-orm

Purpose: scoped MikroORM acquisition, named connections, forked units of work, transactions and repository shorthands.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/mikro-orm/src/connection.module.ts` creates the connection module that exposes the request-scoped manager to repository modules.
- `packages/extensions/mikro-orm/src/repository.module.ts` creates the repository module that owns an entity's repository provider.
- `packages/extensions/mikro-orm/src/decorators/use-mikro-orm.ts` registers lazy configuration and the scoped ORM, and configures one connection module per name.
- `packages/extensions/mikro-orm/src/decorators/use-repository.ts` imports an entity's repository module.
- `packages/extensions/mikro-orm/src/services/mikro-orm-database.ts` owns work boundaries and shutdown draining.
- `packages/extensions/mikro-orm/src/runtime/connection-key.ts` mints one Effect key per connection name.
- `packages/extensions/mikro-orm/src/runtime/entity-manager.ts` reads a connection's context-aware manager.
- `packages/extensions/mikro-orm/src/runtime/repository.ts` reads an entity's repository from a manager.
- `packages/extensions/mikro-orm/src/runtime/repository-key.ts` mints one typed token per entity and connection.

Exports: `UseMikroOrm`, `UseRepository`, `MikroOrmDatabase`, `entityManager`, `repository`, `repositoryKey`, and the `MikroOrmOptions` and `MikroOrmStatics` types.

Tests: `packages/extensions/mikro-orm/test`.

## @efkit/typeorm

Purpose: named TypeORM data sources whose lifetime Efkit owns when it initializes them, and a repository shorthand over TypeORM's own `getRepository`.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/typeorm/src/decorators/use-typeorm.ts` acquires the host's `DataSource` for one name.
- `packages/extensions/typeorm/src/runtime/data-source.ts` is the Effect key of a named connection.
- `packages/extensions/typeorm/src/runtime/repository.ts` reads an entity's repository from a manager.
- `packages/extensions/typeorm/src/runtime/connection-key.ts` mints one Effect key per connection name.

Exports: `UseTypeOrm`, `dataSource`, and `repository`.

Tests: `packages/extensions/typeorm/test`.

## @efkit/drizzle

Purpose: named Drizzle connections. The host builds the database; Efkit acquires it at bootstrap, injects it as-is and closes the driver client at shutdown when the options supply `close`.

Band: Extensions

Entrypoints: `.`.

Key files:

- `packages/extensions/drizzle/src/decorators/use-drizzle.ts` registers each connection's provider over its options.
- `packages/extensions/drizzle/src/runtime/drizzle-database.ts` is the Effect key of a named connection.
- `packages/extensions/drizzle/src/runtime/connection-key.ts` mints one Effect key per connection name.
- `packages/extensions/drizzle/src/types/drizzle.ts` declares the database and `close` options.

Exports: `UseDrizzle`, `drizzleDatabase`, and the `DrizzleOptions` type.

Tests: `packages/extensions/drizzle/test`.

## @efkit/messaging

Purpose: transport-neutral message consumption and EventModule dispatch. Publishing lives in `@efkit/client`.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/messaging/messaging/src/messaging.module.ts` registers consumers.
- `packages/messaging/messaging/src/decorators/use-messaging.ts` declares handlers.
- `packages/messaging/messaging/src/events/dispatch-message.ts` admits one operation per record.
- `packages/messaging/messaging/src/events/cloudevent-record.ts` builds the CloudEvents record of a transport that carries no envelope.

Exports: `MessagingModule`, `UseMessaging`, `OnMessage`, `prepareMessageRouting`, `cloudEventRecord`, `messagingDeclarations`, `On` re-exported from `@efkit/events`, the `MessagingAdapterDefinition` type, and the messaging types.

Tests: `packages/messaging/messaging/test`.

## @efkit/messaging-kafka

Purpose: KafkaJS producer and consumer adapter for messaging.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/messaging/messaging-kafka/src/services/kafka-adapter.ts` implements the adapter.
- `packages/messaging/messaging-kafka/src/services/kafka.ts` builds the adapter definition.
- `packages/messaging/messaging-kafka/src/types/kafka.ts` declares the Kafka types.

Exports: `KafkaAdapter`, `kafka` and the Kafka types. `KafkaAdapter` is both a `MessagingAdapter` and a `ClientAdapter`; its publishing side is `KafkaClientAdapter` from `@efkit/client-kafka`.

Tests: `packages/messaging/messaging-kafka/test`.

## @efkit/messaging-socketio

Purpose: Socket.IO consumer adapter for messaging.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/messaging/messaging-socketio/src/services/socketio.ts` builds the adapter definition.
- `packages/messaging/messaging-socketio/src/services/socket-io-adapter.ts` is the adapter.

Exports: `socketio`, `SocketIoAdapter`, and the `SocketIoOptions` type.

Tests: `packages/messaging/messaging-socketio/test`.

## @efkit/messaging-ws

Purpose: native WebSocket connection handlers over Effect HTTP and sockets, with per-connection event pattern subscriptions, built-in control frames (subscribe, unsubscribe, ping/pong) and `WsAdapter.publish` fan-out.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/messaging/messaging-ws/src/decorators/use-ws.ts` declares WebSocket handlers.
- `packages/messaging/messaging-ws/src/events/dispatch-connection.ts` and `packages/messaging/messaging-ws/src/events/prepare-frame-dispatch.ts` own frame admission; the latter intercepts `{ efkit: "ws" }` control frames before CloudEvent routing and answers `ping` with `pong`.
- `packages/messaging/messaging-ws/src/codecs/json.ts` decodes and encodes frames.
- `packages/messaging/messaging-ws/src/services/ws-hub.ts` is `createWsHub`, which registers connections, compiles subscription patterns, merges matched parameters into the payload and writes published CloudEvents.

Exports: `UseWS`, `ws`, `WsAdapter`, `JsonCodec`, `On` re-exported from `@efkit/events`, `OnMessage` re-exported from `@efkit/messaging`, `WsPublisher` and the WebSocket types including `WsPublishOptions`.

Tests: `packages/messaging/messaging-ws/test` covers frame routing, error boundaries, connection cleanup, publishing with subscriptions and the built-in ping/pong control handler.

## @efkit/tasks

Purpose: typed tasks and cron schedules dispatched through `TaskLifecycle`, with the in-process adapter and the contract persistent adapters implement.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/tasks/tasks/src/task.module.ts` registers workers, gates them on readiness and stops them before the event bus.
- `packages/tasks/tasks/src/decorators/on-task.ts`, `packages/tasks/tasks/src/decorators/on-schedule.ts`, and `packages/tasks/tasks/src/decorators/use-tasks.ts` declare handlers and registrations.
- `packages/tasks/tasks/src/events/plan-tasks.ts` validates a registration; `packages/tasks/tasks/src/events/dispatch-task.ts` runs one job.
- `packages/tasks/tasks/src/services/in-process-tasks.ts` implements the in-process adapter; `packages/tasks/tasks/src/services/task-registration.ts` implements `TaskService`.
- `packages/tasks/tasks/src/lib/every.ts` builds Effect `Cron` values; `packages/tasks/tasks/src/schedules/` normalizes and prepares schedules.
- `packages/tasks/tasks/src/lib/backend-keys.ts`, `packages/tasks/tasks/src/services/backend-submission.ts`, and `packages/tasks/tasks/src/services/backend-dispatch.ts` are shared by persistent adapters.

Exports: `TaskModule`, `UseTasks`, `OnTask`, `OnSchedule`, `TaskLifecycle`, `every`, `inProcessTasks`, `InProcessTasks`, the task errors, the adapter helpers, and the task types.

Tests: `packages/tasks/tasks/test`.

## @efkit/tasks-bullmq

Purpose: BullMQ adapter for tasks, with schedules as BullMQ job schedulers in Redis.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/tasks/tasks-bullmq/src/services/bullmq.ts` builds the adapter definition and its `queue` token.
- `packages/tasks/tasks-bullmq/src/services/bullmq-tasks.ts` implements the adapter.

Exports: `bullMqTasks`, `BullMqTasks`, and the BullMQ adapter types.

Tests: `packages/tasks/tasks-bullmq/test`; the live tests need `EFKIT_TEST_REDIS_URL`.

## @efkit/tasks-agenda

Purpose: Agenda adapter for tasks over an application-supplied Agenda backend.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/tasks/tasks-agenda/src/services/agenda.ts` builds the adapter definition and its `agenda` token.
- `packages/tasks/tasks-agenda/src/services/agenda-tasks.ts` implements the adapter.

Exports: `agendaTasks`, `AgendaTasks`, and the Agenda adapter types.

Tests: `packages/tasks/tasks-agenda/test`; the live tests need `EFKIT_TEST_MONGODB_URI`.

## @efkit/schema-cli

Purpose: headless CLI generation of HTTP and tRPC OpenAPI, gRPC proto, messaging AsyncAPI, GraphQL SDL and JSON-RPC OpenRPC.

Band: Extensions

Entrypoints: `.`, `./openapi`, `./asyncapi`.

Key files:

- `packages/extensions/schema-cli/src/decorators/use-schema-cli.ts` registers the command.
- `packages/extensions/schema-cli/src/commands/schema-generate.ts` declares the command handler.
- `packages/extensions/schema-cli/src/lib/write-files.ts` writes text, JSON, or YAML output.

Exports: `UseSchemaCli` and the `UseSchemaCliOptions` type. `./openapi` and
`./asyncapi` preserve the declaration reader and converter exports from
`@efkit/schema/generators/documents`; `./openapi` also exports
`httpOpenApiAdapter`.

Tests: `packages/extensions/schema-cli/test`.

## @efkit/logger

Purpose: backend-independent Effect logger adapters, Layers and module/decorator composition.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/observability/logger/src/logger.module.ts` registers logging.
- `packages/observability/logger/src/decorators/use-logger.ts` attaches logging.
- `packages/observability/logger/src/lib/is-layer.ts` distinguishes Layer bindings.

Exports: `LoggerModule`, `UseLogger`, and the logger types, including `LoggerAdapter` and `LoggerAdapterDefinition`.

Tests: `packages/observability/logger/test`.

## @efkit/logger-pino

Purpose: Pino adapter for Effect logging.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/observability/logger-pino/src/services/pino-logger.ts` builds the Pino logger.
- `packages/observability/logger-pino/src/services/pino-adapter.ts` provides the adapter definition.

Exports: `pinoAdapter`, `makePinoLogger`, and the `PinoAdapterOptions` type.

Tests: `packages/observability/logger-pino/test`.

## @efkit/logger-consola

Purpose: Consola adapter for Effect logging.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/observability/logger-consola/src/services/consola-logger.ts` builds the Consola logger.
- `packages/observability/logger-consola/src/services/consola-adapter.ts` provides the adapter definition.

Exports: `consolaAdapter`, `makeConsolaLogger`, and the `ConsolaAdapterOptions` type.

Tests: `packages/observability/logger-consola/test`.

## @efkit/ui

Purpose: headless forms, dialogs, stores, a standalone event bus factory, UI message channels, and
optional browser OIDC auth, HTTP, WebSocket and SSE clients shared by the UI runtimes. `createForm(schema, options)`
holds one active `Form`, with instance-specific `initialValues`, Effect `Validation`, Standard
Schema v1 parsing and JSON Pointer addresses. `DialogService.layer()` provides the page-scoped
`Dialog` facade and `DialogStore`; `createStore` builds a subscribable store and `storageStore`
adapts Web Storage to `StateStore`. `createEventBus` builds a browser-safe bus for a UI lifecycle.
`createOidcClient(options?)` returns a distinct token for the optional `oidc-client-ts` wrapper. `createHttpClient` returns a
distinct token for typed or raw requests through Effect `HttpClient`/`FetchHttpClient` and a hidden
EventBus lifecycle. `createWsClient` returns a distinct token for an Effect `Socket` client that
speaks `@efkit/messaging-ws` CloudEvents and owns exact-name subscriptions, reconnect and heartbeat.
`createSseClient` returns a distinct token for a native `EventSource` with event-name subscriptions.
Each of these tokens also exposes a `.channel` for feature events; the feature runtime depends on
the channel, emits into it and follows channel subscribe/unsubscribe lifecycle.
`createChannel` returns a distinct token for a UI-only cross-tab message channel with named and
wildcard subscriptions.
These factories register layer definitions; browser startup builds a snapshot per environment.
React, Ripple and Lit provide the rendering and hooks.

Band: UI

Entrypoints: `.`, `./dialog`, `./form`, `./store`, `./event-bus`, `./channel`, `./oidc-client` (also exported as the deprecated `./auth` alias), `./http`, `./ws`, `./sse`. The root barrel re-exports dialog, form, store and event-bus; `@efkit/ui/oidc-client` has the optional peer dependency `oidc-client-ts` (`^3.5.0`); `@efkit/ui/http` consumes `@efkit/utils` and `@efkit/event-bus`; `@efkit/ui/ws` consumes `@efkit/events` and `@efkit/event-bus`.

Key files:

- `packages/ui/ui/src/dialog.ts`, `form.ts`, `store.ts`, `event-bus.ts`, `channel.ts`, `oidc-client.ts`, `http.ts`, `ws.ts`, `sse.ts` and `index.ts` are the public entrypoint barrels. `packages/ui/ui/src/dialog/dialog-service.ts` is `DialogService`, the page's dialog token and static `layer()`, whose shape is the `Dialog` facade; `packages/ui/ui/src/dialog/dialog-store.ts` is `DialogStore`, the state context token; `packages/ui/ui/src/dialog/create-dialog-store.ts` is `createDialogStore`, which creates one `SubscriptionRef<DialogState>` and the store's `ask` and `render`; `packages/ui/ui/src/dialog/dialog-of.ts` is `dialogOf(store)`, which binds `alert`, `confirm` and `prompt` to the store or falls back to the browser's own dialogs; `packages/ui/ui/src/dialog/shown-dialog.ts` is `shownDialog(store, state)`, which derives the first waiting dialog's `DialogProps`. `packages/ui/ui/src/dialog/types.ts` declares the dialog, service and state types. `packages/ui/ui/src/store/store.ts` is `createStore`: a writable store whose `set` tells its readers; `packages/ui/ui/src/store/storage-store.ts` is `storageStore`, which adapts Web Storage to a `StateStore` with memory fallback; `packages/ui/ui/src/store/types.ts` declares `Store`, `WritableStore` and `StateStore`.
- `packages/ui/ui/src/form/form.ts` is `createForm(schema, options)`, which normalizes the schema and returns a token; `packages/ui/ui/src/form/form-instance.ts` is `createFormInstance`, the form-level state and mutations; `form/form-views.ts` owns scope views, arrays and field bindings; `form/form-checks.ts` owns async check lifecycle and cancellation; `form/form-parse.ts` owns final Standard Schema validation and issue mapping; `form/form-state-helpers.ts` holds pure state and scope helpers. `form/form-field.ts` and `form/field-props.ts` build cached fields and their native prop getters; `form/form-schema.ts`, `form/form-values.ts`, `form/field-event.ts` and `form/form-effect.ts` derive field rules, handle JSON Pointer values, read native events and attach `.promise()`; `form/form-invalid.ts` and `form/form-not-ready.ts` declare the tagged errors; `form/types.ts` declares the form types.
- `packages/ui/ui/src/event-bus/create-event-bus.ts` is `createEventBus(lifecycle, options)`, which delegates to `@efkit/event-bus`'s `createBus` without an `EventModule`, application or module graph. Each bus owns the handler and middleware instances it creates. `packages/ui/ui/src/event-bus/types.ts` declares `CreateEventBusOptions`.
- `packages/ui/ui/src/auth/create-oidc-client.ts` registers each OIDC client token's layer with its
  own store. `auth/auth-layer.ts` builds and scopes `createAuthRuntime` in `auth/auth.ts` for both
  configured and explicitly provided auth. `auth/auth-options.ts` resolves browser defaults and
  validates settings and metadata; `auth/auth-manager.ts` wraps `UserManager`, validates lazy discovery
  and owns event listeners. `packages/ui/ui/src/auth/auth-url.ts` handles callback detection, URL
  cleanup and `returnTo` validation; `auth/auth-headers.ts` builds the HTTP header provider.
- `packages/ui/ui/src/http.ts` exports `createHttpClient` and the `HttpService` type; `packages/ui/ui/src/http/http-client.ts` is `createHttpClient`, the per-call `HttpService` token factory with `.layer` and `.create()`; `http/http-store.ts` is the internal `HttpStore` lifecycle state; `services/http-runtime.ts` owns the per-client EventBus, transport runtime, timeout and close, `services/http-request.ts` builds Effect requests from API descriptors and raw options, `lib/http-parser.ts` resolves default/parser/schema parsing, `events/http-lifecycle.ts` and `events/http-handler.ts` define the internal `UiHttpLifecycle` and `UiHttpHandler`, `middleware/http-auth.ts`, `http/http-envelope.ts` and `http/http-response.ts` run the hidden stages, `errors/http-api-error.ts` is the internal `ApiError`, and `http/types.ts`/`http/internal-types.ts` declare the public and internal types.
- `packages/ui/ui/src/ws.ts` exports `createWsClient` and the WebSocket types. `services/ws-service.ts`
  defines one client, channel and store token per call, and `ws/ws-client.ts` owns the Effect `Socket`
  connection loop, retry and backoff, browser observers, heartbeat, local lifecycle events and
  exact-name channel subscriptions. The WS runtime follows the channel's subscribe/unsubscribe
  lifecycle to send server subscribe frames.
- `packages/ui/ui/src/sse.ts` exports `createSseClient` and the SSE types. `services/sse-service.ts`
  defines one client, channel and status store token per call and manages native `EventSource`
  subscriptions from the channel's subscribe/unsubscribe lifecycle.
- `packages/ui/ui/src/auth/types.ts` declares `AuthChannelEvents`; `auth/auth-service.ts`,
  `auth/create-oidc-client.ts`, `auth/auth-layer.ts` and `auth/auth.ts` provide the auth channel and
  emit `state` and `error` events when auth state changes.
- `packages/ui/ui/src/channel.ts` exports `createChannel`, `ALL_EVENTS` and the channel types.
  `channel/create-channel.ts` defines one service token and layer per call; `channel/channel-runtime.ts`
  owns local named/wildcard fan-out and transport lifecycle; `channel/channel-transport.ts` owns the
  default BroadcastChannel wire with a local-only fallback; `channel/types.ts` declares the channel
  client, event, hook, service, transport and options types.
- `packages/ui/ui/src/services/client-services.ts` holds registered client layer definitions.
  `packages/ui/ui-platform/src/client/client-environment.ts` builds a snapshot of these layers
  together with explicitly supplied services, which take precedence. Each environment owns its
  instances and their scoped cleanup.

Exports: `./dialog` exports `DialogService`, `DialogStore`, `dialogOf`, `shownDialog` and dialog types; `./form` exports `createForm`, `FormInvalid`, `FormNotReady` and form, field, field-prop and state types; `./store` exports `createStore`, `storageStore` and store/storage types; `./event-bus` exports `createEventBus` and `CreateEventBusOptions`; `./oidc-client` exports `createOidcClient`, `AuthService`, `AuthStore`, `authHeaders`, `AuthError` and auth types; `./http`, `./ws` and `./sse` export `createHttpClient`, `createWsClient` and `createSseClient` with their respective types, including `WsChannelEvents` and `SseChannelEvents`; `./channel` exports `createChannel`, `ALL_EVENTS` and the channel types; `./oidc-client` also exports `AuthChannelEvents`. The root barrel exports the dialog, form, store, event-bus and HTTP APIs and types.

Tests: `packages/ui/ui/test/form.test.ts` covers tokens, fields, validation, nested pointers, arrays, sub-contexts, async checks, Standard Schema parsing and prop getters; `packages/ui/ui/test/auth.test.ts` covers defaults, supplied metadata, lazy discovery and issuer validation, storage bridging, callbacks, URL cleanup, returnTo validation, event projection, sign-in/out, token freshness, SSR and disposal; `packages/ui/ui/test/http.test.ts` covers typed and raw requests, base URL/headers/provider precedence, authHeaders, parsers/schema, empty and non-2xx responses, timeout, interruption, custom transport/fetch/requestInit, close/drain and client isolation; `packages/ui/ui/test/dialog.test.ts` builds `DialogService.layer()`, hands the dialogs to a view and answers them; `packages/ui/ui/test/store.test.ts` checks that a store tells its readers; `packages/ui/ui/test/event-bus.test.ts` covers the UI event bus factory; `packages/ui/ui/test/ws.test.ts` covers connection state, socket ids, local lifecycle events, exact-name channel subscriptions, control frames, reconnection, close-code policy, heartbeat and dispose; `packages/ui/ui/test/ws-network.test.ts` covers offline/online, visibility and page lifecycle; `packages/ui/ui/test/channel.test.ts` covers named/wildcard delivery, listener isolation, unsubscribe and disposal, subscription lifecycle observers, injected cross-tab transports, the BroadcastChannel wire and local-only fallback; feature tests cover auth, WS and SSE channel emission and subscription-driven server/native wiring.

## @efkit/ui-platform

Purpose: pages, layouts and slots as handlers of the modules that mount them,
served over HTTP through a runtime the host provides. The platform is runtime-agnostic.

Band: UI

Entrypoints: `.`, `./hydration`, `./router`.

Key files:

- `packages/ui/ui-platform/src/decorators/page.ts`, `packages/ui/ui-platform/src/decorators/layout.ts` and `packages/ui/ui-platform/src/decorators/slot.ts` declare a page (a route), a layout (a route prefix) and a slot (content a page or layout lists by name), each a handler class with an optional `handle()` that loads its data; a server action is a class made with `Schema.TaggedClass`, shared by the browser and the server, run by an `@Action(Class)` handler, the dispatcher's decorator from `@efkit/events`, which the server entry re-exports with `ActionContext`; the browser entry's `Action` (`packages/ui/ui-platform/src/decorators/declare-action.ts`) marks the class and holds nothing of the events package.
- `packages/ui/ui-platform/src/decorators/use-ui.ts` is `@UseUi(prefix, { routes, actions })`, applied to every module that owns pages: it takes the handler classes, the namespaces of files, or the glob or `RegExp` the Vite plugin expands, serves each page with one `@Get` handler under the prefix through `UseHttp`'s `server.url`, and runs each handler with a `handle()` and each action as an event of that module. `packages/ui/ui-platform/src/decorators/error-page.ts` is `@ErrorPage`, declared on the root module, which registers the error handler that answers for every module.
- `packages/ui/ui-platform/src/router/create-ui-routes.ts` and `packages/ui/ui-platform/src/lib/match-ui-route.ts` index and match the pages by the patterns `routePattern` compiles (`packages/ui/ui-platform/src/router/route-pattern.ts`), with optional params, and `packages/ui/ui-platform/src/lib/ui-chains.ts` derives every page's layout chain from path prefixes.
- `packages/ui/ui-platform/src/services/page-environment.ts` binds the container view of the module that mounts a handler, which its `handle()` and its component's `environment` read through, and resolves a service synchronously from the projected Effect context or a committed module provider; `Environment` declares `run` and `resolve`.
- `packages/ui/ui-platform/src/services/compile-ui.ts` resolves every page, layout and slot once, and `packages/ui/ui-platform/src/services/render-page.ts` is the page pipeline: the layouts' `handle()`, the page's, the slots', the render and the document; a request for `payloadPath` is answered with the payload alone by `packages/ui/ui-platform/src/services/ui-payload-handler.ts`, which leaves out the data the browser holds (`packages/ui/ui-platform/src/lib/read-have.ts`) and names the plan's shape (`packages/ui/ui-platform/src/lib/plan-id.ts`); a `handle()` that calls `cancel` (`packages/ui/ui-platform/src/lib/cancel.ts`) stops the render with 204; an action that calls `refresh` (`packages/ui/ui-platform/src/lib/refresh.ts`) marks its answer for a refresh; with a platform that streams, `packages/ui/ui-platform/src/lib/stream-page.ts` sends the shell as soon as the runtime wrote it and `packages/ui/ui-platform/src/lib/ui-document-template.ts` is the document around it.
- `packages/ui/ui-platform/src/services/ui-platform.ts` is the runtime contract the host provides, `packages/ui/ui-platform/src/services/ui-server.ts` the `UiServer` key the route handlers read, `packages/ui/ui-platform/src/ui.module.ts` builds it once for every module's `@UseUi` and mounts the payload and action routes, and `packages/ui/ui-platform/src/services/ui-actions-handler.ts` serves the runtime's server functions at `actionsPath` followed by a hash, the only route the browser reaches them by (`useDispatcher`): a same-origin POST that runs in the environment of the page it names, and says in a header when the action asked to refresh. `publicFailure` (`packages/ui/ui-platform/src/lib/public-failure.ts`) is what every runtime answers a failed server function with: a tagged failure's message, or `Internal server error` after logging any other failure, and its status: the error status of a `Respondable` tagged failure, or 500.

Package manifest: the `efkit` field of `package.json` tells `@efkit/vite` whether a package may run in the browser (`browser`), which dependencies have no side effects (`pure`) and which decorators only the server needs (`server`: `@efkit/core` lists `UseLayer`); the browser build also removes the `handle()` of every class that carries a decorator of an `@efkit/*` package; `@efkit/core`, `@efkit/utils`, `@efkit/event-bus`, `@efkit/ui`, `@efkit/ui-platform`, `@efkit/ui-platform-ripple`, `@efkit/ui-platform-react`, `@efkit/ui-ripple` and `@efkit/ui-react` carry it.

Exports: `UseUi`, `Page`, `Layout`, `Slot`, `Action` (from `@efkit/events`), `actionsPath`, `ErrorPage`, `UiModule`, `UiRouteHandler`, `UiActionsHandler`, `UiPlatform`, `pageHeader`, `payloadPath`, `payloadUrl`, `reuseHeader`, `refreshHeader`, `readHave`, `writeHave`, `hashOf`, `planId`, `cancel`, `refresh`, `UiServer`, `PageEnvironment`, `metadataTokens`, `readPlan`, `pageContext`, `createRoutes`, `matchRoute`, `payloadId`, `rootId`, `runAnswered`, `registerServerFunctions`, `serverFunctionRegistry` and the UI types.

`./hydration` is the browser's entry, without the server (`UseUi`, the decorators and the helpers the browser reads; `packages/ui/ui-platform/src/client/index.ts`). It also holds what every component runtime shares in the browser: `readUiPayload`, `clientView` and `clientErrorView` read the server's payload into a view (`packages/ui/ui-platform/src/client/payload.ts`, `packages/ui/ui-platform/src/client/client-view.ts`, `packages/ui/ui-platform/src/client/client-error-view.ts`); `closedPayload` shows the page behind a closed slot page from what the browser holds (`packages/ui/ui-platform/src/client/closed-payload.ts`); and `createClientEnvironment` is the browser's environment (`packages/ui/ui-platform/src/client/client-environment.ts`), built once from the browser's Layer; `Environment.resolve` reads a service from that built context synchronously. `runAnswered` (`packages/ui/ui-platform/src/lib/run-answered.ts`), exported from the server's entry and from `./hydration`, answers an Effect `Stream` as an `AsyncIterable` for the call hooks of every runtime, and ends it when the call's `signal` aborts. The router's `route` lists its fields as `serverRouter` does, so a page that prints its route hydrates with the text the server rendered. `./router` is the router: `href`, `isCurrent` and `resolveHref`, the address a navigation or an `isCurrent` check resolves to (`packages/ui/ui-platform/src/router/href.ts`, `packages/ui/ui-platform/src/router/is-current.ts`, `packages/ui/ui-platform/src/router/resolve-href.ts`), with its types; `serverRouter`, the router a page reads while the server renders it (`packages/ui/ui-platform/src/router/server-router.ts`); and `createUiRouter`, which follows links, `navigate` and history over a route the runtime provides, with the cells its address and shown route live in (`packages/ui/ui-platform/src/client/create-ui-router.ts`). `registerServerFunctions` records the server functions a build compiled out of components, which the runtime serves, and the browser's scripts and stylesheets, whose tags `packages/ui/ui-platform/src/lib/ui-assets.ts` writes into the head of every document beside the payload script (`packages/ui/ui-platform/src/services/register-server-functions.ts`, `packages/ui/ui-platform/src/services/server-function-registry.ts`); a runtime that writes the whole document reads them from `UiStreamTemplate`, beside `payloadScript`.

Tests: `packages/ui/ui-platform/test/ui.test.ts` serves routes in process with a stub runtime.

## @efkit/ui-platform-ripple

Purpose: the Ripple runtime: server rendering, `useDispatcher` for calling server
actions from a component, the client route and the browser entry.

Band: UI

Entrypoints: `.`, `./hydration`, `./router`, `./vite`.

Key files:

- `packages/ui/ui-platform-ripple/src/vite/ripple.ts` is the renderer `efkit({ renderer: ripple() })` takes: Ripple's compiler and the browser mount; `packages/ui/ui-platform-ripple/src/vite/svg-components-plugin.ts` makes a component of a plain `.svg` import over Vite's `?raw`.
- `packages/ui/ui-platform-ripple/src/services/ripple-ui-platform.ts` is the host layer that provides the runtime, `packages/ui/ui-platform-ripple/src/services/ripple-renderer.ts` renders with `ripple/server`, and `packages/ui/ui-platform-ripple/src/services/ripple-root.ts` composes the layouts, the page and the slots into one root component.
- `packages/ui/ui-platform-ripple/src/services/use-dispatcher.ts` is `useDispatcher`: it turns an action class into a function of the action that the Vite plugin compiles into a server function dispatching it, and resolves with what the handler returned, an `AsyncIterable` when it returned an Effect `Stream` (`runAnswered` of `@efkit/ui-platform` converts it, for `useDispatcher` and `useServerAction` alike); the compile step is `@efkit/vite`'s `inlineActionsPlugin`, which `packages/ui/ui-platform-ripple/src/vite/ripple-inline-actions.ts` runs per `.tsrx` module with Ripple's parser and `packages/ui/ui-platform-ripple/src/vite/inline-actions-renderer.ts`, where the hooks come from and how the browser calls a server function and `packages/ui/ui-platform-ripple/src/services/ripple-actions.ts` serves the compiled functions through Ripple's handler, answering a `Stream` as a stream, from the registry `packages/ui/ui-vite/src/plugins/efkit-actions.ts` builds as `virtual:efkit/actions`; `packages/ui/ui-platform-ripple/src/services/ripple-environment.ts` is the environment context a component reads; `packages/ui/ui-platform-ripple/src/services/ripple-stream.ts` renders a page as a stream when `RippleUiPlatform.layer({ streaming: true })` asks.
- `packages/ui/ui-platform-ripple/src/client/mount-ui.ts` mounts or hydrates the page a browser is on, it creates the shared `createUiRouter` of `@efkit/ui-platform/hydration` with Ripple's `tracked` cells, `packages/ui/ui-platform-ripple/src/client/ripple-browser.ts` is the browser host, which merges `DialogService.layer()` into the browser services, and the program that hydrates the page, `packages/ui/ui-platform-ripple/src/client/ui-browser.ts` its service key, `packages/ui/ui-platform-ripple/src/client/ui-route.ts` is the client route whose shared layouts persist across navigations, and `packages/ui/ui-platform-ripple/src/client/track-ui-page.ts` routes the calls of `useDispatcher`, which Ripple sends to its own path, to the platform's route and tags them with the page and shows the page again when an action asked to refresh.

Exports: `RippleUiPlatform`, `rippleUiPlatform`, `RippleUiEnvironment`, `rippleRoot`, `registerServerFunctions`, `useDispatcher`, `useServerAction`, `useEffectCallback` and the platform option types; `./environment` exports `RippleUiEnvironment` and the `Environment` type; `./hydration` exports `RippleBrowser`, `Browser`, `RippleUiEnvironment`, `useDispatcher`, `useServerAction`, `useEffectCallback`, `hydrate`, `createClientEnvironment` (from `@efkit/ui-platform/hydration`), `trackPage`, `mountedRoute`, `pageHeader` and the `Environment` type; `./router` exports `useRouter` and the router of `@efkit/ui-platform/router`; `./vite` exports `ripple`.

Tests: `packages/ui/ui-platform-ripple/test/vite` runs the SVG component plugin, `packages/ui/ui-platform-ripple/test/server` serves routes through `createApplication` in process, and `packages/ui/ui-platform-ripple/test/client` mounts components and navigates in jsdom.

## @efkit/ui-platform-react

Purpose: the React runtime: server rendering and streaming of the document, the view tree that
keeps shared layouts mounted, `useDispatcher` for calling server actions from a component, the
browser host and the Vite renderer.

Band: UI

Entrypoints: `.`, `./hydration`, `./router`, `./vite`.

Key files:

- `packages/ui/ui-platform-react/src/services/react-ui-platform.ts` is the host layer that provides the runtime, `packages/ui/ui-platform-react/src/services/react-renderer.ts` renders a view with `react-dom/server` (whole, or as a stream that carries the payload script in its head when `ReactUiPlatform.layer({ streaming: true })` asks, through `packages/ui/ui-platform-react/src/lib/head-script.ts`), and `packages/ui/ui-platform-react/src/services/react-actions.ts` serves the compiled server functions: a value as devalue text, a `Stream` as NDJSON that stops when the reader stops or the request aborts.
- `packages/ui/ui-platform-react/src/services/document.ts` is the document React renders and hydrates, `packages/ui/ui-platform-react/src/services/view-root.ts` the tree of levels and slots over it, `packages/ui/ui-platform-react/src/services/view-store.ts` the store whose level and slot descriptors keep their identity while what they read is equal, and `packages/ui/ui-platform-react/src/services/level-environment.ts` the context each level provides for the call hooks.
- `packages/ui/ui-platform-react/src/services/cells.ts` makes the cells `createUiRouter` of `@efkit/ui-platform/hydration` keeps its address and shown route in, `packages/ui/ui-platform-react/src/router/use-router.ts` is `useRouter`, which renders again when they change, and `packages/ui/ui-platform-react/src/types/props.ts` types the page, layout and slot props with `children` and `slots` as React nodes.
- `packages/ui/ui-platform-react/src/client/mount-ui.ts` hydrates the page a browser is on, `packages/ui/ui-platform-react/src/client/react-browser.ts` is the browser host, which merges `DialogService.layer()` into the browser services, `packages/ui/ui-platform-react/src/client/rpc.ts` is the browser's request to a server function, held until the page is shown again when the action asked to refresh (`packages/ui/ui-platform-react/src/client/page-refresh.ts`), and `packages/ui/ui-platform-react/src/client/use-dispatcher.ts` and `packages/ui/ui-platform-react/src/client/use-server-action.ts` are the call hooks.
- `packages/ui/ui-platform-react/src/vite/react.ts` is the renderer `efkit({ renderer: react() })` takes: the compile step of `@efkit/vite` over Vite's own parse of `.tsx` and `.ts` files (`packages/ui/ui-platform-react/src/vite/react-inline-actions.ts`, `packages/ui/ui-platform-react/src/vite/inline-actions-renderer.ts`), `@vitejs/plugin-react`, and a browser entry that imports the Fast Refresh runtime first.

Exports: `ReactUiPlatform`, `reactUiPlatform`, `registerServerFunctions`, `useDispatcher`, `useServerAction`, `useEffectCallback`, `LevelEnvironment` and the platform option and props types; `./environment` exports `LevelEnvironment` and the `Environment` type; `./hydration` exports `useDispatcher`, `useServerAction`, `useEffectCallback`, `rpc`, `ReactBrowser`, `Browser`, `LevelEnvironment`, `pageHeader`, `createClientEnvironment`, the `Environment` type and the props types; `./router` exports `useRouter` and the router of `@efkit/ui-platform/router`; `./vite` exports `react`.

Tests: `packages/ui/ui-platform-react/test/server` renders views and serves routes in process, `packages/ui/ui-platform-react/test/client` hydrates and navigates in jsdom, and `packages/ui/ui-platform-react/test/vite` runs the compile step over `.tsx` programs.

## @efkit/ui-react

Purpose: the React variant of Efkit's UI features: `useStore`, `useService` and `useSubscriptionRef`, the form, auth, channel, WebSocket and SSE hooks, the environment-aware dialog hooks, and the dialog with the package's own dialog component.

Band: UI

Entrypoints: `.`, `./dialog`, `./form`, `./store`, `./services`, `./channel`, `./oidc-client` (also exported as the deprecated `./auth` alias), `./ws`, `./sse`. The root barrel re-exports the dialog, form, store and services APIs; `./oidc-client` exports `useAuth` and the auth APIs/types; `./channel` exports `createChannelHook`, `createChannel`, `ALL_EVENTS` and the channel APIs/types; `./ws` exports `useWs`, `useWsEvent` and the WebSocket APIs/types; `./sse` exports `useSse`, `useSseEvent` and the SSE APIs/types.

Key files:

- `packages/ui/ui-react/src/services/use-store.ts` is `useStore`: a store as a component reads it, through `useSyncExternalStore`, so a change renders the component again; the subscription lives as long as the component.
- `packages/ui/ui-react/src/services/use-service.ts` is `useService(token)`, which resolves a service synchronously from `LevelEnvironment`; `packages/ui/ui-react/src/services/use-subscription-ref.ts` is `useSubscriptionRef(ref)`, which follows a `SubscriptionRef` through `useSyncExternalStore` and the page environment.
- `packages/ui/ui-react/src/form/use-form.ts` is `useForm`, which creates and publishes the token's instance once per component, keeps its latest checks wrapped in the page environment and subscribes the component with `useStore`; `use-form-context.ts` resolves the active instance's cached sub-context with `useStore`; `use-field.ts` returns one field's derived state with `useStore`; `form-checks.ts` wraps async checks in the page environment.
- `packages/ui/ui-react/src/dialog/use-dialog.ts` is `useDialog`, which resolves `DialogService` through `useService` and falls back to `dialogOf()`; `packages/ui/ui-react/src/dialog/use-render-dialog.ts` is `useRenderDialog(view, options)`, which resolves `DialogStore` and sets and restores the dialog view from a component. `packages/ui/ui-react/src/dialog/dialog-host.tsx` is `DialogHost`, which resolves `DialogStore` and draws each dialog in a portal over the page: the view in the dialog context, its `view` prop, or `NativeDialog`, the browser-dialog default; `packages/ui/ui-react/src/dialog/dialog.tsx` is `DialogView`, the optional HTML dialog; `dialog-options.ts` builds its options and `types.ts` declares `DialogHostProps`. `packages/ui/ui-react/src/form/` holds `use-form.ts`, `use-form-context.ts`, `use-field.ts` and `form-checks.ts`.
- `packages/ui/ui-react/src/auth/use-auth.ts` follows the token's auth store and starts its service on mount.
  The hooks under `packages/ui/ui-react/src/ws/`, `packages/ui/ui-react/src/sse/` and
  `packages/ui/ui-react/src/channel/` resolve the passed client token, follow its connection state
  and execute handlers in the page environment; `channel/create-channel-hook.ts` binds a channel
  token to a hook with named-event and `ALL_EVENTS` overloads.

Exports: `./dialog` exports the dialog hooks/components and dialog APIs/types; `./form` exports the form hooks and form APIs/types; `./store` exports `useStore`, `createStore`, `storageStore` and store types; `./services` exports `useService` and `useSubscriptionRef`; `./oidc-client` exports `useAuth` and the auth APIs/types; `./channel` exports `createChannelHook`, `createChannel`, `ALL_EVENTS` and the channel APIs/types; `./ws` exports `useWs`, `useWsEvent` and the WebSocket APIs/types; `./sse` exports `useSse`, `useSseEvent` and the SSE APIs/types. The root barrel exports the dialog, form, store and services APIs/types.

Tests: `packages/ui/ui-react/test` mounts `useStore`, `DialogHost`, `useAuth`, the channel hooks and the WebSocket hooks in jsdom.

## @efkit/ui-ripple

Purpose: the Ripple variant of Efkit's UI features: `useStore`, `useService` and `useSubscriptionRef`, the form, auth, channel, WebSocket and SSE hooks, the environment-aware dialog hooks, and the dialog with the package's own dialog component.

Band: UI

Entrypoints: `.`, `./dialog`, `./form`, `./store`, `./services`, `./channel`, `./oidc-client` (also exported as the deprecated `./auth` alias), `./ws`, `./sse`. The root barrel re-exports the dialog, form, store and services APIs; `./oidc-client` exports `useAuth` and the auth APIs/types; `./channel` exports `createChannelHook`, `createChannel`, `ALL_EVENTS` and the channel APIs/types; `./ws` exports `useWs`, `useWsEvent` and the WebSocket APIs/types; `./sse` exports `useSse`, `useSseEvent` and the SSE APIs/types.

Key files:

- `packages/ui/ui-ripple/src/services/use-store.ts` is `useStore`: a store as a component reads it, the store's value in a tracked value that the store's next write updates; the subscription lives as long as the component.
- `packages/ui/ui-ripple/src/services/use-service.ts` is `useService(token)`, which resolves a service synchronously from `RippleUiEnvironment`; `packages/ui/ui-ripple/src/services/use-subscription-ref.ts` is `useSubscriptionRef(ref)`, which follows a `SubscriptionRef` into a tracked value through the page environment.
- `packages/ui/ui-ripple/src/dialog/use-dialog.ts` is `useDialog`, which resolves `DialogService` through `useService` and falls back to `dialogOf()`; `packages/ui/ui-ripple/src/dialog/use-render-dialog.ts` is `useRenderDialog(view, options)`, which resolves `DialogStore` and sets and restores the dialog view from a component. `packages/ui/ui-ripple/src/dialog/dialog-host.tsrx` is the render of `DialogHost`, which resolves `DialogStore` and draws each dialog in a portal over the page: the view in the dialog context, its `view` prop, or `NativeDialog`, the browser-dialog default; `packages/ui/ui-ripple/src/dialog/dialog.tsrx` is the render of `DialogView`, the optional HTML dialog. `dialog-host.ts` and `dialog.ts` are their typed exports: TypeScript reads a `.tsrx` module as `any`, so the public types are declared there; `dialog-options.ts` builds its options and `types.ts` declares `DialogHostProps`. `packages/ui/ui-ripple/src/form/` holds `use-form.ts`, `use-form-context.ts`, `use-field.ts`, `form-checks.ts` and `reactive-proxy.ts`.
- `packages/ui/ui-ripple/src/auth/use-auth.ts` follows the token's auth store and starts its service in a
  Ripple effect. The hooks under `packages/ui/ui-ripple/src/ws/`, `packages/ui/ui-ripple/src/sse/` and
  `packages/ui/ui-ripple/src/channel/` resolve the passed client token, track its connection state
  and execute handlers in the page environment; `channel/create-channel-hook.ts` binds a channel
  token to a hook with named-event and `ALL_EVENTS` overloads.
- Ripple compiles a component for the server and for the browser, so the package is published as its sources: the application's Vite compiles `src` as it does the application's own components, and `dist` holds the declarations.

Exports: `./dialog` exports the dialog hooks/components and dialog APIs/types; `./form` exports the form hooks and form APIs/types; `./store` exports `useStore`, `createStore`, `storageStore` and store types; `./services` exports `useService` and `useSubscriptionRef`; `./oidc-client` exports `useAuth` and the auth APIs/types; `./channel` exports `createChannelHook`, `createChannel`, `ALL_EVENTS` and the channel APIs/types; `./ws` exports `useWs`, `useWsEvent` and the WebSocket APIs/types; `./sse` exports `useSse`, `useSseEvent` and the SSE APIs/types. The root barrel exports the dialog, form, store and services APIs/types.

Tests: `packages/ui/ui-ripple/test` mounts `useStore`, `DialogHost`, `useAuth`, the channel hooks and the WebSocket hooks in jsdom.

## @efkit/ui-platform-lit

Purpose: the Lit runtime: server rendering of functional Lit templates and `LitElement` custom elements with `@lit-labs/ssr`, streaming boundaries, browser hydration, the router and Effect environment controllers.

Band: UI

Entrypoints: `.`, `./environment`, `./hydration`, `./controllers`, `./router`, `./vite`.

Key files:

- `packages/ui/ui-platform-lit/src/services/lit-renderer.ts` is `litUiPlatform`: it renders views with Lit SSR, extracts `<title>`, `<meta>` and `<link>` into the document head, streams the shell before a `stream()` boundary settles, and lazily serves compiled server functions.
- `packages/ui/ui-platform-lit/src/services/view-template.ts` builds the Lit template for layouts, pages, slots and slot pages; functional components are plain templates and `LitElement` classes render as custom elements with property bindings and an internal level bound to the component.
- `packages/ui/ui-platform-lit/src/services/efkit-controller.ts` is `EfkitController`: it registers a Lit controller with its host and resolves Effect services from the browser client environment or the server-rendered level; `environment-of.ts` reads the current Effect environment and `define-property.ts` implements the property decorators.
- `packages/ui/ui-platform-lit/src/services/router-controller.ts` is `RouterController`; `packages/ui/ui-platform-lit/src/client/server-actions-controller.ts` is `ServerActionsController`; the `useDispatcher` and `useRouter` exports are property decorators, while `useServerAction(this, fn)` and `useEffectCallback(this, fn)` wrap a function as a callable field that resolves the host environment when called.
- `packages/ui/ui-platform-lit/src/client/mount-ui.ts` hydrates the server view, follows router cells, retains layout state across navigation and disposes the client environment; `lit-browser.ts` provides `LitBrowser.layer`/`mount`.
- `packages/ui/ui-platform-lit/src/vite/lit.ts` is the `lit()` renderer for `@efkit/vite`, compiling `useDispatcher` decorators and `useServerAction(this, fn)` calls and mounting with `LitBrowser`.

Exports: root exports `LitUiPlatform`, `litUiPlatform`, `registerServerFunctions`, `LitUiEnvironment`, `LevelEnvironment`, `EfkitController`, `ServerActionsController`, `stream`, the call helpers, property decorators and Lit prop types; `./hydration` exports `LitBrowser`, `Browser`, `rpc`, `EfkitController`, `ServerActionsController`, the call helpers and property decorators, `LitUiEnvironment`, `pageHeader`, `createClientEnvironment`, `stream` and hydration types; `./controllers` exports `EfkitController`, `environmentOf`, `defineProperty` and level types; `./router` exports `RouterController`, `useRouter` and router types; `./vite` exports `lit`.

Tests: `packages/ui/ui-platform-lit/test/server` covers Lit SSR rendering, custom elements, head hoisting, streaming and Effect controllers; `test/client` and `test/vite` cover controller lifecycle, action wrapping and decorator compilation.

## @efkit/ui-lit

Purpose: the Lit bindings for Efkit UI features: stores, services, forms, dialogs, auth, WebSocket and SSE controllers and property decorators.

Band: UI

Entrypoints: `.`, `./dialog`, `./form`, `./store`, `./services`, `./oidc-client` (alias `./auth`), `./ws`, `./sse`.

Key files:

- `packages/ui/ui-lit/src/services/` holds `StoreController`, `SubscriptionRefController`, the `useStore`, `useService` and `useSubscriptionRef` decorators and the event-handler runner; controllers extend `EfkitController` and consume the page Effect environment.
- `packages/ui/ui-lit/src/form/` holds `FormController`, `FieldController`, `FormContextController`, their decorators and environment-aware checks.
- `packages/ui/ui-lit/src/dialog/` holds `NativeDialog` (the default browser dialog), `DialogView` (the optional HTML dialog), `DialogHost`, `RenderDialogController` and `useDialog`.
- `packages/ui/ui-lit/src/auth/`, `ws/` and `sse/` hold the feature controllers and decorators mirroring the React and Ripple packages.

Exports: root exports the dialog, store, services and form APIs; each feature entrypoint exports its controllers, decorators and re-exports the core `@efkit/ui` APIs/types.

Tests: `packages/ui/ui-lit/test` and the Lit candidate in `apps/ui-benchmark` exercise the controllers, decorators and hydration.

## @efkit/vite

Purpose: the renderer-neutral Vite plugin of an Efkit UI application: it lowers the decorators, takes its renderer's compiler through the `renderer` option, runs `main` in development behind Vite's dev server, generates the browser entry and `virtual:efkit/assets`, and builds the browser and the server.

Band: UI

Entrypoints: `.`, `./syntax`. The `efkit-routes` binary writes the route types.

Key files:

- `packages/ui/ui-vite/src/plugins/efkit.ts` composes the plugins; `packages/ui/ui-vite/src/plugins/efkit-build.ts` configures the browser and server builds, `packages/ui/ui-vite/src/plugins/efkit-dev.ts` runs and proxies the application in development, `packages/ui/ui-vite/src/plugins/efkit-modules.ts` generates the browser entry and `virtual:efkit/assets`, and `packages/ui/ui-vite/src/plugins/efkit-actions.ts` registers from the server entry the server functions every component exports (`virtual:efkit/actions`), and `packages/ui/ui-vite/src/plugins/efkit-inline-actions.ts` is the compile step of `useDispatcher` and `useServerAction`, the same for every renderer (`packages/ui/ui-vite/src/services/inline-actions.ts`, `packages/ui/ui-vite/src/services/inline-action-sites.ts`, `packages/ui/ui-vite/src/services/captured-names.ts`), which takes from the renderer what differs (`packages/ui/ui-vite/src/types/inline-action-renderer.ts`). `packages/ui/ui-vite/src/types/ui-vite-renderer.ts` is what a renderer provides, `packages/ui/ui-vite/src/plugins/efkit-browser.ts` keeps the server out of the browser build, as each package's `efkit` manifest field says (`packages/ui/ui-vite/src/lib/package-manifest.ts`): it removes the decorators of the server packages and the `handle()` of every class marked `@Page`, `@Layout`, `@Slot` or `@Action`, with the imports only they used (`packages/ui/ui-vite/src/services/strip-server-decorators.ts`, `packages/ui/ui-vite/src/services/handler-methods.ts`), `packages/ui/ui-vite/src/plugins/efkit-route-types.ts` writes the declaration file that registers the pages' routes, each joined to its module's `@UseUi` prefix, on `@efkit/ui-platform/router` (`packages/ui/ui-vite/src/services/page-routes.ts`, `packages/ui/ui-vite/src/services/route-types.ts`), `packages/ui/ui-vite/src/plugins/efkit-routes.ts` expands a glob or `RegExp` of `@UseUi` routes into the files' namespaces, a glob relative to the file that holds the call (`packages/ui/ui-vite/src/services/discover-routes.ts`), and `packages/ui/ui-vite/src/syntax` holds the AST helpers renderers share.
- `packages/ui/ui-vite/src/lib/start-worker.ts` starts the development child process and relays its module requests and hot updates to Vite's server environment; `packages/ui/ui-vite/src/services/dev-worker.ts` is the module runner it runs. `packages/ui/ui-vite/src/plugins/efkit-server-hot.ts` makes the server's component modules accept their own hot updates (`packages/ui/ui-vite/src/services/server-hot-module.ts`). `packages/ui/ui-vite/src/services/routes-cli.ts` is the `efkit-routes` command, which writes the route types without the dev server.

Exports: `efkit`, its option type, `UiViteRenderer`, `inlineActionsPlugin`, `inlineActions`, `inlineActionPrefix`, `actionHash` and the `InlineActionRenderer` type; `./syntax` exports `walk`, `references`, `patternNames` and `pruneImports`.

`virtual:efkit/assets` names the browser's scripts and stylesheets for the server entry, which registers them so the platform writes their tags into each document's head, and the built files for `UseHttp({ static })`; a renderer's `mount.devImports` are imported first by the browser entry while Vite serves it. `packages/ui/ui-vite/src/plugins/efkit-browser.ts` and `packages/ui/ui-vite/src/plugins/efkit-routes.ts` parse `.tsx` files as JSX through `packages/ui/ui-vite/src/lib/source-lang.ts`.

Tests: `packages/ui/ui-vite/test` holds unit tests of the generated code, with a renderer other than Ripple, React or Lit, `vite.integration.test.ts`, which builds and runs the Ripple example through the plugin, and `react-vite.integration.test.ts`, which does the same for the React example.

## apps/efkit

Purpose: the `@efkit/create` scaffolding application and client type generator: an Efkit CLI application with the commands `create`, `module:add`, `feature:add` and `type:generate`. See `apps/efkit/README.md` for local binaries, templates and commands.

Band: Application

Entrypoints: no `exports`. The binaries are `create` (`dist/create.js`) and `efkit` (`dist/index.js`).

Key files:

- `apps/efkit/src/main.ts` and `apps/efkit/src/cli.ts` are the entrypoints of the two executables.
- `apps/efkit/src/app.ts` is the composition root.
- `apps/efkit/src/modules/create/create.module.ts`, `apps/efkit/src/modules/module-add/module-add.module.ts`, `apps/efkit/src/modules/feature-add/feature-add.module.ts`, and `apps/efkit/src/modules/type-generate/type-generate.module.ts` implement the four commands.
- `apps/efkit/templates/` holds the project, capability and feature templates.
- `apps/efkit/tsdown.config.ts` builds both entrypoints with `efkitCompiler()`.

Exports: none.

Tests: `apps/efkit/test`.

## apps/benchmark

Purpose: private development benchmarks for framework and transport critical paths.

Band: Application

Entrypoints: none.

Key files:

- `apps/benchmark/suite/run.ts`, `apps/benchmark/suite/workload.ts`, and the other `suite` files run the comparisons.
- `apps/benchmark/bench/selector.ts`, `apps/benchmark/bench/stage.ts`, and `apps/benchmark/bench/profile.ts` hold isolated microbenches.
- `apps/benchmark/REPORT.md` records measured results.
- `apps/benchmark/README.md` documents the workloads.

Exports: none.

Tests: no test files. The `package.json` `test` script runs the suite in verify mode, and the root `benchmark:verify` command runs it.

## apps/docs

Purpose: the `@efkit/docs` documentation site, an Astro Starlight application. Its build generates the API reference with TypeDoc from the built declaration entrypoints, and its `check:*` scripts verify the site's links, references, versions and examples.

Band: Application

Entrypoints: none.

Key files:

- `apps/docs/astro.config.mjs` configures Starlight, the TypeDoc reference plugins and tagged release verification.
- `apps/docs/src/content/docs/` holds the site's pages.
- `apps/docs/examples/` holds the runnable examples the pages include.
- `apps/docs/scripts/build.mjs` builds the site, `apps/docs/scripts/check-site.mjs` runs it and its checks in order, and the other check scripts run individual documentation checks.
- `apps/docs/src/versions.mjs` lists source-site snapshots; the site build rejects a nonempty list.

Exports: none.

Tests: no test directory. The `check:*` scripts of `apps/docs/package.json` run the site's checks, and its `check` script runs them together for the root `docs:site:check`.

## examples/example-cli

Purpose: the canonical small application. Its greeting module declares the `@app/greeting` settings and provides an in-memory repository, a greeting service and a greeting command through generator providers; the application's own `CliModule` runs the command after readiness.

Band: Application

Entrypoints: none.

Key files:

- `examples/example-cli/src/main.ts` and `examples/example-cli/src/app.ts` are the entrypoint and composition root.
- `examples/example-cli/src/config/application.ts` supplies app settings.
- `examples/example-cli/src/infrastructure/logging/logging.module.ts` wires the Pino logger capability, and `examples/example-cli/src/infrastructure/cli/cli.module.ts` is the application's own command runner.
- `examples/example-cli/src/modules/greeting/greeting.module.ts` composes the feature.
- `examples/example-cli/src/modules/greeting/presentation/commands/greet.commands.ts` declares the command.

Exports: none.

Tests: `examples/example-cli/test`.

## examples/example-grpc

Purpose: a small gRPC example.

Band: Application

Entrypoints: none.

Key files:

- `examples/example-grpc/src/main.ts`, `examples/example-grpc/src/app.ts`, and `examples/example-grpc/src/cli.ts` are the entrypoints.
- `examples/example-grpc/src/modules/greeter/greeter.module.ts` composes the feature.
- `examples/example-grpc/src/modules/greeter/presentation/handlers/say-hello.handlers.ts` declares the handler.

Exports: none.

Tests: `examples/example-grpc/test`.

## examples/example-kafka

Purpose: a Kafka consumer and publisher that share one `kafka()` adapter through `UseMessaging` and `UseClient`.

Band: Application

Entrypoints: none.

Key files:

- `examples/example-kafka/src/main.ts` and `examples/example-kafka/src/app.ts` are the entrypoint and composition root.
- `examples/example-kafka/src/cli.ts` runs `UseSchemaCli`, and `examples/example-kafka/src/config/kafka.ts` supplies the broker settings.
- `examples/example-kafka/src/modules/orders/orders.module.ts` composes the feature.
- `examples/example-kafka/src/modules/orders/presentation/handlers/order-created.handlers.ts` declares the handler.
- `examples/example-kafka/src/modules/orders/infrastructure/services/publisher.service.ts` publishes through the injected client.

Exports: none.

Tests: `examples/example-kafka/test`.

## examples/example-protocols

Purpose: a tRPC server, a JSON-RPC server and a Socket.IO server in one application.

Band: Application

Entrypoints: none.

Key files:

- `examples/example-protocols/src/main.ts` and `examples/example-protocols/src/app.ts` are the entrypoint and composition root.
- `examples/example-protocols/src/cli.ts` runs `UseSchemaCli`, and `examples/example-protocols/src/config/protocols.ts` supplies the ports.
- `examples/example-protocols/src/modules/greeter/greeter.module.ts` composes the feature.
- `examples/example-protocols/src/modules/greeter/presentation/handlers/trpc-hello.handlers.ts`, `examples/example-protocols/src/modules/greeter/presentation/handlers/jsonrpc-hello.handlers.ts`, and `examples/example-protocols/src/modules/greeter/presentation/handlers/socket-hello.handlers.ts` declare the handlers.

Exports: none.

Tests: `examples/example-protocols/test`.

## examples/example-uws

Purpose: an HTTP application with service keys and signal-aware shutdown over uWebSockets.js.

Band: Application

Entrypoints: none.

Key files:

- `examples/example-uws/src/main.ts` and `examples/example-uws/src/app.ts` are the entrypoint and composition root.
- `examples/example-uws/src/config/http.ts` supplies HTTP settings.
- `examples/example-uws/src/modules/greeting/greeting.module.ts` composes the feature.
- `examples/example-uws/src/modules/greeting/presentation/handlers/get-greeting.handlers.ts` and `examples/example-uws/src/modules/greeting/presentation/handlers/post-greeting.handlers.ts` declare the routes.

Exports: none.

Tests: `examples/example-uws/test`.

## examples/example-ui-ripple

Purpose: an application of pages, layouts and slots, with Ripple components, over `@efkit/ui-platform`, started by Vite through `@efkit/vite`.

Band: Application

Entrypoints: none.

Key files:

- `examples/example-ui-ripple/src/main.ts` and `examples/example-ui-ripple/src/app.ts` are the entrypoint and composition root; `app.ts` imports the modules and declares the error pages.
- `examples/example-ui-ripple/vite.config.ts` applies `@efkit/vite` with the Ripple renderer and Tailwind; `examples/example-ui-ripple/src/modules/counter` has the `Bump` action (`actions/bump.actions.ts` defines it, `actions/bump.handler.actions.ts` runs it) behind two buttons.
- `examples/example-ui-ripple/src/modules/users/users.module.ts` mounts the users pages, the section layout and the user detail slot page under `/users`, with the `FindUser` action (`examples/example-ui-ripple/src/modules/users/actions`) that the detail component calls with `useDispatcher`.
- `examples/example-ui-ripple/src/modules/site/site.module.ts` and `examples/example-ui-ripple/src/modules/dashboard/dashboard.module.ts` mount the shell, with the visitors slot, whose footer count is followed live through the `Visits` action (`examples/example-ui-ripple/src/modules/site/actions`) that returns the service's `Stream`, and the dashboard, whose page handler loads its stats, under `/`.

Exports: none.

Tests: `examples/example-ui-ripple/test`, run by the `ui-ripple-server` Vitest project.

## examples/example-ui-react

Purpose: the UI example with React components, over `@efkit/ui-platform-react`: the same pages, layouts, slots, actions and modules as `examples/example-ui-ripple`, started by Vite through `@efkit/vite`.

Band: Application

Entrypoints: none.

Key files:

- `examples/example-ui-react/src/main.ts` provides `ReactUiPlatform.layer({ streaming: true })` beside the HTTP server, the one line that differs from the Ripple example's entry; `examples/example-ui-react/vite.config.ts` applies `@efkit/vite` with the React renderer and Tailwind.
- `examples/example-ui-react/src/modules/site/components/app-shell.tsx` is the shell layout: it writes the document's title and meta tags, which React hoists into the head, where Efkit puts the browser's script and stylesheets.
- `examples/example-ui-react/src/modules/site/components/visitors.tsx` follows the `Visits` action's `Stream` from an effect, and `examples/example-ui-react/src/modules/users/components/user-detail.tsx` calls the `FindUser` action from a button.
- `examples/example-ui-react/src/assets/components.css` holds the components' styles, which a React component has no scoped `<style>` for.

Exports: none.

Tests: `examples/example-ui-react/test`, run by the `ui-react-server` Vitest project; its page test makes the same visible-text assertions as the Ripple example's.
