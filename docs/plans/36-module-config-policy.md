# Module config policy plan

> For the agent shipping roadmap item 36. Kind: procedure.

Add `@Module({ unique: true })`, delete `ProviderModule`, and recheck the
module init hooks. The roadmap item is [36. Module config
policy](../roadmap.md). Items 34, 33, and 35 depend on this one, so run it
first.

## Facts

- `@Module` validates its options in
  `packages/core/src/decorators/module.ts`: the accepted keys are `deps`,
  `visibility`, `namespace`, `name`, `rootOnly`; unknown keys throw
  `Unknown module option: <key>` and `rootOnly` must be a boolean. The
  options shape is `ModuleOptionsDefinition` in `packages/core/src/types/core.ts`.
- The graph is composed in
  `packages/core/src/composition/module-graph.ts`: `createModuleGraph` walks
  imports and throws when a non-root module imports a `rootOnly` module
  (`<name> is root-only: import it from the application root, not from
  <module>`); `indexImports` builds the `shared` map, one entry per owner
  whose use carries `use.visibility?.shared`.
- Decided semantics: `unique` defaults to `false`; the check runs during
  init on the module's identity within a scope, not on its options; shared
  uses are exempt; a configured use counts by its module class; nested uses
  inside another module's graph are not siblings.
- The duplication split is decided: duplication in meaning is fixed by
  `unique: true` (the module is single in its scope by design); duplication
  in logic is a module that allows several uses but declares the same token
  per use, and is fixed in the module's init.
- Modules to mark `unique: true`:
  - `CliModule` (`packages/cli/src/cli.module.ts`) and its `InvocationModule`
    (`packages/cli/src/events/invocation.module.ts`) — one command
    invocation handler per application.
  - `LoggerModule` (`packages/logger/src/logger.module.ts`) — replace its
    existing throw (`LoggerModule requires exactly one registration per
    application`) with the declarative rule.
  - `HealthModule` (`packages/health/src/health.module.ts`) — subsumes the
    cross-module duplicate check in
    `packages/health/src/planning/service-checks.ts` (`<name> is registered
    as a health service by multiple modules`).
  - `ApiDocumentModule` (`packages/apidocs/src/api-document.module.ts`,
    already `@Module({ rootOnly: true })`) — also removes its unchecked
    same-handler-class token collision.
  - `DispatcherModule` (`packages/events/src/dispatcher.module.ts`) — under
    the shared-use exemption: `UseDispatcher`
    (`packages/events/src/decorators/use-dispatcher.ts`) is its only
    composer and always uses `{ shared: true }`, and its init merges every
    use into one `Dispatcher` service. A non-shared second instance would
    collide on the `Dispatcher` token.
  - The config module of item 35 — `rootOnly` and `unique: true`.
- Modules that stay non-unique: `EventModule`
  (`packages/events/src/event.module.ts`, `@Module({ namespace: "efkit",
  name: "events" })`) — `UseEvents`
  (`packages/events/src/decorators/use-events.ts`) composes it non-shared
  while `UseHttp` (`packages/http/src/decorators/use-http.ts`) composes it
  shared twice (request and route events) and messaging, tasks, and the CLI
  each once more; `HttpModule` (multiple servers per application);
  `MessagingModule` and `TaskModule` stay open. `RequestModule`
  (`packages/http/src/events/request.module.ts`) and `InvocationModule`
  take no configuration today and stay unconfigurable.
- `ProviderModule` is decided deleted: its init in
  `packages/core/src/provider.module.ts` only feeds
  `context.useLayer(provider, registration)` into the declaration queue,
  and the hook-level `useLayer` itself writes directly to
  `packages/core/src/composition/declaration-queue.ts`. Remove it and its
  exports in `packages/core/src/index.ts`, and update the debug-log
  reference in `packages/app/src/services/application-runtime.ts`
  (`prepared.graph.modules.includes(ProviderModule)`).
- No lifecycle split: `useLayer` is valid only during init,
  `module.get` resolves from start onward, and providers resolve at start in
  dependency order. One init hook stays.

## Steps

1. **Add the option.** Extend `ModuleOptionsDefinition` and the `@Module`
   validation with `unique: boolean`, defaulting to `false`, stored in
   `coreMetadata.module` like `rootOnly`.

2. **Enforce in the graph.** In `createModuleGraph`, fail during init when
   two non-shared sibling uses of a `unique: true` module share a scope; the
   error names the module and the scope.

3. **Mark the modules.** Set `unique: true` on the modules listed above and
   delete their ad hoc guards: the logger's registration-count throw and the
   health module's cross-module duplicate-service check.

4. **Delete `ProviderModule`.** Remove the file, its exports, and the
   runtime reference; record the breaking removal in the release notes
   without an alias.

5. **Recheck init hooks.** Verify each `onStartupInit` holds the logic rule:
   `EventModule`, `DispatcherModule`, `HttpModule`, `RpcModule`, and
   `CliModule` merge their uses into one plan, index, or server group;
   `MessagingModule` and `TaskModule` register per-use tokens and throw on a
   duplicate adapter (`Messaging adapter is registered more than once`,
   `Tasks adapter is registered more than once`).

6. **Test.** Cover sibling rejection, configured-use rejection, shared-use
   exemption, nested legality, the `rootOnly` interaction, the multi-server
   HTTP case, and the token-per-use audit. The existing dispatcher
   multi-registration behavior is proven in
   `packages/events/test/dispatcher.test.ts`; keep it green.

7. **Close.** Remove the roadmap item when it ships and delete this plan
   file.
