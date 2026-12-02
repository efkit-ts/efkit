# Effect access to class services

## Status and objective

This is the implementation handoff for review. Do not start implementation
until the owner approves this document or starts a session to execute it.
No implementation step is complete yet.

Effex users should be able to retrieve an existing class-token provider from
Effect code without converting the service into an Effect-specific class:

```ts
import { Module, serviceKey, UseLayer } from "@effex/core";
import { On, UseEvents } from "@effex/events";

class GreetingService {
  greet(name: string): string {
    return `Hello, ${name}!`;
  }
}

@On("greet")
class GreetingHandler {
  *handle() {
    const greetings = yield* serviceKey(GreetingService);
    return greetings.greet("Ada");
  }
}

@Module()
@UseLayer(GreetingService)
@UseEvents({ handlers: [GreetingHandler] })
class GreetingModule {}
```

Both access paths see the existing instance. The class stays ordinary
TypeScript; retrieving it doesn't wrap its methods or make Promise work
cancellable. `serviceKey` is proposed, not available in the starting tree.

## Read first and known evidence

Read [repository rules](../../AGENTS.md), [package rules](../../packages/AGENTS.md),
[core](../../packages/core/AGENTS.md), [events](../../packages/events/AGENTS.md),
[app](../../packages/app/AGENTS.md), [compiler](../../packages/compiler/AGENTS.md)
and [example rules](../../apps/AGENTS.md), plus
[architecture](../ARCHITECTURE.md) and [request lifecycles](../request-lifecycles.md).
Before writing Effect code, read the installed `node_modules/effect/AGENTS.md`
in full. Use the repository toolchain (Effect 4.2.0, supported Node, pnpm
12.23.0). Stay on the current dependency pins.

An isolated prototype on 2026-12-02 passed typed key and generator inference,
tsrs resolution of aliased direct calls, and actual bootstrap rejection of
missing and sibling-private class tokens using **simulated** dependency facts.
An explicitly registered Effect key resolved the same class instance in an
owner-projected hook. Host dispatch and dispatch from a different owner did
not automatically get the target's key. The scratch fixtures were removed.
This proves feasibility, **not** that the compiler emits these facts or that
event projection already works. Re-establish the behavior with the isolated
gates below; do not ship the prototype's simulated constructor facts.

On the reviewed base, `d1da0c5`, targeted non-fixing lint reproduced two
unrelated existing errors: `unicorn/no-empty-file` in
`packages/utils/src/lib/type.ts` and `eslint/curly` in
`packages/utils/src/lib/every.ts`. The final gate must report them separately
if still present. Do not fix them in this feature or use the auto-fixing
`pnpm lint` to check the baseline.

## Design contract

### Keys, ownership and lifetime

- Export `serviceKey` from `@effex/core`. Accept an ordinary class or abstract
  class token and return a real Effect key whose yielded value and requirement
  are the token's instance type. This is TypeScript typing, not compile-time
  registration or nominal separation of structurally identical types. Runtime
  identity is the constructor object, not its name. Reuse the same key across
  applications using the same core instance; never cache service values here.
- `@UseLayer(Class)` stays unchanged. For
  `{ token: Repository, useClass: SqlRepository }`, use `serviceKey(Repository)`.
  The rule follows the registered token and also applies to class-token value,
  factory and Effect providers. Native Effect service keys are used directly.
  Keep `get(Class)` and `inject: [Class]` for imperative reads and acquisition
  ordering; synthetic keys are not a second DI registration syntax.
- Publish class aliases from committed bindings, using the existing Effect
  context projection and visibility predicate, including receiver grants.
  Do not use the generated public key as the private acquisition key. Preserve
  owner-scoped `SettingsService`, `ModuleInfo` and `DIContainer` views and the
  existing `LoggingService` binding. Reuse existing native aliases where they
  exist. Do not publish an unscoped container or bypass fixed-binding checks.
- Reserved generated keys cannot be supplied by another Effex provider or
  native Layer, even by constructing a different key with the same string.
  At an owner boundary remove inherited managed keys, including unregistered
  synthetic keys carried from another app. Overlay only that owner's bindings.
  Preserve the caller's unrelated Effect context, lifecycle scope, spans,
  transport services and interruption. This is framework isolation, not a
  sandbox against code explicitly supplying its own Effect context _inside_
  an invocation. A missing key at runtime fails via normal Effect lookup.
- Module hooks, registered handlers, selected middleware and registered error
  handlers run under their **declaration owner**, not the dispatch caller,
  EventModule, root or a caller-provided metadata field. Global middleware
  applies globally but does not acquire global permissions. A middleware
  replacement uses the replacing declaration's owner. Project per callback,
  not per route or stage; one stage can contain several owners.
- Providers remain application singletons. A fresh invocation scope/store
  does not create another provider instance. Lookup sees the current
  committed binding after a dynamic replacement; existing constructor-held
  references and compiled routes are not hot-swapped. No dynamic route
  installation, scope-per-request providers, new runtime, automatic method
  lifting, or wholesale constructor migration. Preserve the construction
  path used by method decorators, including the [cache proposal](./cache.md).

### Bootstrap validation

- Infer the common `yield* serviceKey(Token)` form in a public instance method
  body of a class declaration, where `Token` is a statically resolved class
  or abstract-class declaration accessible outside the method. Class
  expressions are outside initial inference coverage.
  Support named imports (including aliases and
  local re-exports) and static namespace properties. Do not search nested
  functions/classes or interpret helpers, method-local class tokens, computed
  references, cached keys, or a method returning an inline `Effect.gen`
  callback. The inferred direct form means a **required** application binding,
  even on a conditional branch. No interpreter or dry run of a handler.
- For indirect or compiler-free consumers, export
  `@RequiresServices(() => [GreetingService])` from `@effex/core`. It declares
  lazy, validation-only facts on a public instance method. Merge explicit and
  inferred facts by class identity. Do not add a service class decorator,
  constructor arguments, or acquisition edges, except the pre-init demands
  described below.
  Undeclared dynamic lookups can fail on use; do not claim bootstrap coverage
  for them. `serviceKey` remains usable in ordinary unmanaged Effects when
  provided explicitly by the caller.
- Bootstrap validates resolved prototype methods selected by the real
  application graph. For `onStartupInit`, validate and demand the required
  **pre-init** providers before running the hook; a provider declared by an
  init hook is too late. For start/ready/execute/stop/drain hooks and registered
  event callbacks, validate after the provider graph is committed and
  instances exist, **before start hooks or readiness**. This lets validation
  read the actual prototype method after a `useClass` or factory substitution.
  Do not invoke accessors or otherwise change support for opaque methods; they
  receive no automatic requirements. Native Layers still acquire first.
  Keep provider acquisition, configuration callbacks, disposal and manually
  constructed routes outside the inference guarantee. Use existing `inject`
  and captured dependencies in providers and disposers.
- Failed validation identifies owner, method and token and distinguishes
  absent from inaccessible. Startup fails through the existing rollback
  path. A class provider registered dynamically validates its acquisition
  dependencies through the current container API; it cannot satisfy a
  bootstrap demand retroactively. Do not add a runtime handler-registration API.
- TypeScript checks values and native Effect requirements, not the decorator
  graph. A pre-deploy check must bootstrap **the compiled target application**
  and shut it down for every supported production configuration variant.
  Use isolated external resources, retaining equivalent provider selection
  and visibility. Do not run `onApplicationExecute` or dispatch business work
  in this check. A compile-only check or a smoke test with a different graph
  is not deployment coverage. This repository need not add a deployment job.

## Execution protocol

1. Follow steps **00-13 in order**. Only the current step may be `IN PROGRESS`.
   Before editing, verify that every earlier step is `PASS` and its evidence
   still applies to the current tree. Do not skip implementation or mark a
   step passing because a later test is planned.
2. Run the named, isolated checks and the common focused checks below. If
   using a name filter, verify that the expected cases ran, not just exit code
   zero. Tests use local fixtures, scoped shutdown in `finally` or Effect
   finalizers, and `Deferred`/fiber coordination rather than sleeps or live
   remote services.
   Vitest normally runs [only decorator lowering](../../vitest.config.ts);
   use explicit facts in runtime unit tests and the actual compiler harness
   for compiler claims.
3. Before moving on, replace the step's ledger entry with status, files
   changed, exact commands and pass/fail counts, verified facts, and material
   notes (trade-offs, remaining limits, or `None`). Format the plan after each
   ledger edit with `pnpm exec oxfmt docs/plans/class-service-effect-access.md`.
   For a failed step, record `BLOCKED` with the failure and what was tried,
   fix and re-run it, and do **not** begin the next step. If a fix changes an
   earlier contract, reopen and reverify the affected earlier gates before
   proceeding. No skipping, disabling or loosening a failing test to advance.
4. Preserve unrelated work, including staged changes. Do not commit unless
   asked. Do not run workspace-wide check/lint/test/build/format, unfiltered
   Vitest, or the full benchmark matrix until step 13, after **all**
   implementation steps pass. Intermediate work is not a release of the
   feature. For any step editing TypeScript, type-check the touched entries
   and tests: create a temporary tsconfig extending the absolute workspace
   `tsconfig.json`, set `files` to those files (absolute), `include` and
   `exclude` to `[]`, and `typeRoots` to the workspace `node_modules/@types`. Run
   `pnpm exec effect-tsgo tsc --noEmit -p <temporary-tsconfig>` and delete it.
   Run `pnpm exec effect-tsgo oxlint --type-aware <changed-ts-files>` without
   fixes and `pnpm exec oxfmt --check <changed-files>` on that step's files.
   If the lint plugin build is missing, build only `@effex/oxlint-plugin`.
   New test, type, lint or format failures block the current step. Do not
   add a second permanent test toolchain.

## Implementation steps

### 00. Record the baseline

- Record the base commit, existing dirty paths, tool versions and the selected
  tests. Run
  `pnpm exec vitest run packages/core/test/use-layer.test.ts packages/core/test/di-session.test.ts packages/events/test/ordering.test.ts`.
- Confirm the known lint baseline with
  `pnpm exec effect-tsgo oxlint --type-aware packages/utils/src/lib/type.ts packages/utils/src/lib/every.ts`.
  Record exact diagnostics and exit code; if they have already been fixed,
  require a clean final lint run. No other lint failure is pre-approved.
- In [the component benchmark](../../packages/events/test/event-bus.bench.test.ts),
  add a gated case that bootstraps a registered event plus plain middleware,
  dispatches a fixed literal through the real bus, checks the result and
  closes the app in `finally`. Use separate declarations for the handler
  and global middleware, and plain callbacks with no service lookups.
  Register `MessageLifecycle` with the handler and the global middleware;
  use its `validate` stage. Reuse the warmed median helper and leave the
  existing ownerless cases intact. Record three independent baseline samples with
  `pnpm --filter @effex/events bench:bus`, with the same workload to be used in
  steps 07, 08 and 13. The existing ownerless case alone does not measure
  this change. Preserve the step-00 benchmark patch and exact baseline source
  inputs for reruns: use the recorded commit in a separate local worktree,
  applying only the benchmark patch and any pre-existing source edits that
  were part of the measurement. Never switch/reset the active worktree.
- **Exit:** all selected tests and the new benchmark case run and pass before
  production changes; expected lint status, operation counts and baseline
  samples are in the ledger.

**Dispatch performance gate (07, 08 and 13):** Run
`pnpm --filter @effex/events bench:bus` with the step-00 workload. Compare
warmed medians on the same machine and record counts. If the measured
registered-case cost rises more than 10%, alternate three baseline/candidate
pairs to confirm. A repeatable increase above 10% blocks the current step.
Prefer an allocation-light overlay of the current context using already
indexed committed bindings; reusing one projection for an uninterrupted
same-owner run is allowed only if it preserves per-callback permissions,
store/scope, stage services and restoration. Never skip isolation based on
the absence of inferred facts, or cache a merged caller context across
invocations. Label these numbers as synthetic component costs.

### 01. Provide a stable, typed key for a class token

- Add the single root export. Use a `WeakMap` of class identity to key and a
  reserved `effex/class-service/` namespace with a unique per-core-instance
  suffix; a name may help diagnostics but is not an identifier. Use Effect's
  `Context.Service`, not a custom iterator or resolver. Return the existing
  keys for SettingsService, ModuleInfo and LoggingService; give DIContainer a
  synthetic key. Don't mutate the target class or affect `UseLayer` here.
- Add `packages/core/test/service-key.test.ts`. In a native Effect test,
  explicitly provide one instance and retrieve it with `yield* serviceKey`.
  Test aliases, two distinct same-named classes, an abstract class, and
  rejection of invalid input/native keys. Type-check a positive yield and an
  expected type error for an unprovided program at a native run boundary.
- **Gate:** `pnpm exec vitest run packages/core/test/service-key.test.ts` plus
  the focused type-check of that file. **Exit:** the real key works independent
  of Effex registration, with no constructor/registration side effect.

### 02. Publish aliases in the existing owner projection

- Trace [normalization](../../packages/core/src/providers/normalize-layer.ts),
  [acquisition](../../packages/core/src/services/effect-runtime-resources.ts)
  and [session projection](../../packages/core/src/services/effect-runtime-session.ts).
  Extend the committed key index: publish aliases for ordinary class tokens,
  reusing owner/receiver filtering and the existing view invalidation.
  Resolve owner-sensitive built-ins through their existing per-owner
  construction, not raw committed values. Test lookup through `yield*`/the
  projected context; don't require a new `app.get(key)` API.
- Filter the reserved namespace in `projectContext` even when the target app
  doesn't know a particular key. Reject the reserved prefix in ordinary and
  native Layer binding validation. Do not strip unmanaged keys or lifecycle
  services. Do not add class aliases to the flat private acquisition
  context. Use the same projection at the owner-scoped app `provide` boundary
  (root owner) and ensure the logger install path cannot inherit foreign
  synthetic keys from the acquisition environment. Keep privileged
  `app.get(Class)`, bootstrap order and `undefined` values unchanged.
- Extend `use-layer.test.ts` for class/value/factory/Effect registration and
  alias-vs-implementation token identity; reuse constructor metadata fixtures
  to assert `===`. Cover direct, shared, global, sibling and handoff receiver
  access across the DI/app tests; use a supplied foreign key in the negative
  case so a bare missing value cannot produce a false pass. Assert
  SettingsService and ModuleInfo see the owner, and DIContainer resolves with
  the same permissions as its injected view.
- **Gate:** `pnpm exec vitest run packages/core/test/use-layer.test.ts packages/core/test/di-session.test.ts packages/app/test/handoff.test.ts`.
  Add `packages/app/test/runtime.test.ts` to the same run for the root
  `app.provide` projection. Verify a foreign synthetic key is removed and
  an unmanaged key is retained there. **Exit:** no duplicate construction,
  no scope leak, and native registration/collision and owner-projection
  regressions pass without events.

### 03. Preserve dynamic updates, isolation and cleanup

- Apply the same alias-index update on dynamic commit/replacement. Don't expose
  pending or failed acquisitions; preserve owners and receiver grants on
  replacement and invalidate warmed views only as part of the existing
  mutation/close mechanism. Do not invalidate an old context by mutating it
  in place. Don't change shutdown ordering or mask the original startup failure
  with a new error in the read path used for startup logging.
- In `di-session.test.ts`, warm the owner's view, add and replace a
  class-token binding, fail an acquisition, retry, and check a subsequent
  projection observes the right version. Keep sibling access blocked and test
  two concurrently open runtimes for the same root/service key: same key,
  separate instances, one disposer per owned acquisition, no disposal of
  supplied values. Reuse existing staged rollback/cancellation tests.
- **Gate:** `pnpm exec vitest run packages/core/test/di-session.test.ts packages/core/test/staged-runtime.test.ts`.
  **Exit:** dynamic class access follows existing commit/rollback,
  permission and exactly-once cleanup semantics.

### 04. Add explicit invocation facts without changing construction

- Add the method decorator `RequiresServices(() => [...])` and an internal
  reader for the chosen callable. Use the existing [declaration store](../../packages/core/src/metadata/declarations.ts)
  and standard method-decorator validation. Keep immutable facts separate from
  [constructor and method-decorator DI](../../packages/core/src/providers/create-provider-plan.ts).
  Read durable compiler facts from an immutable own property under
  `Symbol.for("effex:invocation-services")`, using the existing compiled
  declaration reader. Store explicit facts under a distinct key so they merge
  instead of overwriting compiler facts. Resolve token callbacks lazily and
  validate runtime token shape; deduplicate by identity, not string.
- Choose the actual descriptor by walking the resolved object's prototype
  chain (including its own data properties). A shadowing member wins; do
  not call getters or inherit hidden/stale facts. The explicit decorator
  must be applied to the selected method (outermost if another decorator
  replaces it). Follow existing metadata snapshot semantics.
- Extend `metadata-decorators.test.ts`: late value ref, duplicate/same-name
  tokens, inherited versus overridden method, unsupported targets and a
  callback that returns an invalid token. Supply fake immutable facts in
  a fixture only to exercise the reader; do not treat it as compiler proof.
- **Gate:** `pnpm exec vitest run packages/core/test/metadata-decorators.test.ts`
  plus the focused type-check of it. **Exit:** facts are independent of
  service instances, and declaring a fact alone never adds injection arguments.

### 05. Validate module-hook requirements at bootstrap

- In [staged acquisition](../../packages/core/src/services/effect-runtime-resources.ts),
  read the actual [discovered init method](../../packages/core/src/composition/discover-init-hooks.ts)
  and feed its facts into the [pre-init planner](../../packages/core/src/providers/bootstrap-provider-planner.ts)
  alongside that module's constructor demand. Read facts against the snapshot.
  After successful acquisition, validate start, ready, execute, stop and drain
  against the committed binding index before returning from commit. Keep the
  hook names aligned with [app scheduling](../../packages/app/src/services/application-runtime.ts);
  core must not import app. Use the existing owner resolver/visibility policy;
  wrap expected validation errors with the requester and preserve the cause.
- Add `packages/core/test/class-service-bootstrap.test.ts`. Start a host
  whose init hook actually yields an early service. Check init-only late
  dependency fails before init, a late provider succeeds for a declared
  post-init hook, and an inaccessible or missing requirement on an execute
  hook fails startup **without executing it**. Assert ordinary rollback
  releases acquired resources once and never enters start/ready after failure.
- **Gate:** `pnpm exec vitest run packages/core/test/class-service-bootstrap.test.ts packages/app/test/lifecycle.test.ts`.
  **Exit:** required hooks fail at their specified boundary without reordering
  unrelated acquisitions or needing event or compiler changes.

### 06. Add the capability staging and per-callback projection seam

- Add one `@effex/core/extension` helper,
  `stageInvocation(module, registration, token, method)`. It records the
  registered invocation in the existing [declaration queue](../../packages/core/src/composition/declaration-queue.ts)
  and returns a projector bound to that registration owner's **live**
  session view. Follow the private writer pattern used for logger installs.
  Check active init lease and identity of the `ModuleUse`; never accept an
  arbitrary caller-supplied owner to grant access. At seal/commit deduplicate
  validation by `(owner, token, method)` and use the step 05 validator on
  selected methods on acquired instances. Do not attach validation edges
  to `ProviderPlan.dependencies` (a handler may require the bus that builds it).
- Add an optional hook-to-projector map on `LifecycleStage`, keyed by the
  actual callback reference. At [lifecycle compile](../../packages/core/src/runtime/compile-lifecycle.ts)
  resolve it once per callback and apply it with `Effect.updateContext` around
  the **existing** `invoke` and result capture. Keep callable hooks and the
  projection-free path intact. No second invocation, scope or Effect runner.
  Don't capture a context snapshot when staging or compiling.
- Add a tiny custom-capability fixture to `class-service-bootstrap.test.ts`:
  staged requirements resolve for the importer; copied registrations or
  expired init leases fail; a missing requirement fails before readiness,
  without running the callback. Extend `compiled-lifecycle.test.ts` for two
  projectors in one stage, an unmanaged value, and caller-context restoration
  on failure. Assert hook result capture and scoped finalization still work.
- **Gate:** `pnpm exec vitest run packages/core/test/class-service-bootstrap.test.ts packages/core/test/compiled-lifecycle.test.ts`.
  **Exit:** the generic seam works with a custom capability, independently of
  event integration, and the same scope covers invocation and cleanup.

### 07. Wire registered event and error handlers

- Stage each ordinary/transport handler and registered error handler in
  [EventModule init](../../packages/events/src/event.module.ts), using the
  registering `ModuleUse`. Keep the resolved handler object and pass its
  projector through [bus construction](../../packages/events/src/events/build-event-bus.ts)
  to the handle hook of [registered routes](../../packages/events/src/services/event-bus.ts).
  Use the error registration owner, not the failed route metadata. Apply
  this to the shared compilation path for generic, prepared, enveloped and
  owned-child dispatch, including host dispatch with no inherited context.
  Leave manual/ownerless routes unchanged; don't trust `options.module`
  or add any transport-specific owner lookup.
- Add `packages/events/test/class-service-owners.test.ts`. A sibling dispatches
  a handler that successfully yields its private token; the sibling's own
  token is absent from the handler even if present in the caller's context.
  Assert host dispatch resolves the same instance. Prove a registered error
  handler sees its own service and that the original failure remains intact.
  Missing and inaccessible declared tokens reject startup with zero handler
  calls. Include an `EventBus` dependency declared on a handler, proving
  validation doesn't create a constructor cycle.
- **Gate:** `pnpm exec vitest run packages/events/test/class-service-owners.test.ts packages/events/test/event-bus.test.ts packages/events/test/nested.test.ts`.
  Also run `pnpm exec vitest run packages/http/test/http.test.ts packages/app/test/runtime.test.ts`
  and the dispatch performance gate from step 00.
  **Exit:** registered handle hooks use their declared owner across the
  dispatch paths, legacy ownerless execution is unchanged, and the scoped
  regression suites and performance gate pass.

### 08. Wire middleware and exercise nested ownership

- Preserve the selected owner through
  [route descriptors](../../packages/events/src/events/route-descriptors.ts)
  and [replacement resolution](../../packages/events/src/events/middleware-replacements.ts).
  Global/module entries use the registration owner, handler attachments the
  handler owner, and replacements the replacing declaration owner. Stage
  **selected** hooks, not unused stages or replaced originals. Build projector
  entries alongside existing bound callbacks without collapsing different
  owners, method parameter variants or scopes. Preserve envelope hooks'
  separate owner assignments and the existing stage ordering.
- In `class-service-owners.test.ts`, run global, local and handler middleware
  with distinct visibility in a shared stage, include a replacement and
  repeated use of one middleware class by different owners. Prove a
  middleware with a sibling-private dependency is rejected at bootstrap,
  while an unselected/replaced stage is not validated. Exercise nested and
  overlapping dispatch using barriers; verify caller visibility is restored,
  child stores/scopes stay distinct, and original failures and finalizers
  survive interruption. Exercise the owned-child shortcut and a composed
  envelope so the ordinary dispatch test can't hide either path.
- **Gate:** `pnpm exec vitest run packages/events/test/class-service-owners.test.ts packages/events/test/nested.test.ts packages/events/test/ordering.test.ts packages/events/test/middleware-parameters.test.ts packages/events/test/middleware-replacements.test.ts`.
  Also run `pnpm exec vitest run packages/http/test/http.test.ts packages/app/test/runtime.test.ts`
  and the dispatch performance gate from step 00.
  **Exit:** every selected callback is validated and projected for its own
  owner; ordering, result capture, nesting, stop/drain and performance pass.

### 09. Recognize direct service lookups in tsrs

- Extend [semantic analysis](../../packages/compiler/src/compiler/tsrs-analyzer.ts)
  with method facts separate from constructor facts. Seed a canonical helper
  symbol from the resolved `@effex/core` export (including import/re-export
  module specifiers in project sources); dereference aliases when comparing
  the callee and class symbols. The tsrs checker can get the module symbol
  at the specifier and query `getMemberInModuleExports`. Don't compare
  identifier text alone, walk into calls, analyze installed package sources,
  or reconstruct registrations. Keep constructor analysis generic.
- Add semantic fixtures in [compiler tests](../../packages/compiler/test/semantic.test.ts):
  aliased imports and class tokens, local re-export, namespace lookup,
  same-name local function, repeated token, shadowing method-local tokens
  and nested helper calls. Include a plain class unrelated to Effex. Assert
  exact facts/method attribution and explicitly document unsupported shapes.
- **Gate:** `pnpm exec vitest run packages/compiler/test/semantic.test.ts`.
  **Exit:** real tsrs yields the expected dependency facts, including the
  negative cases, without relying on an emitter or graph validation.

### 10. Emit lazy facts and prove the compiled bootstrap gate

- Extend the pre-lowering [source edits](../../packages/compiler/src/compiler/injection-edits.ts)
  and [plugin](../../packages/compiler/src/compiler/injection-plugin.ts) with a
  standard method decorator that emits immutable, lazy facts on the method
  function. Preserve source maps, existing constructor facts and TDZ safety.
  Attach the same lazy facts to the raw and outer decorated method (without
  overwriting the outer method's own compiled facts). Treat this
  conservatively: a method replacement retains declared requirements; use
  explicit facts on the selected method for any added indirect requirements.
  Inherited methods use the selected base function; an unrelated replacing
  class or an overriding method does not receive another function's facts.
  Do not import a runtime helper in generated code.
- Use the real [Rolldown/tsdown build harness](../../packages/compiler/test/compiler.test.ts).
  Add a `class service access` group: a valid compiled app bootstraps and shuts
  down; a host dispatch proves `===` with constructor access; missing and
  sibling-hidden direct requirements reject **before any handler call** in
  separately compiled root variants. Include an aliased/late import, an
  inherited or transparent decorated method, an explicitly declared
  indirect lookup, and a successful runtime factory substitution. Require
  failure from emitted facts: no `defineInjection`, manual Effect provisioning,
  manual requirement decorator on direct cases, or forced dispatch in negatives.
- **Gate:** `pnpm exec vitest run packages/compiler/test/compiler.test.ts -t "class service access"`; the fixture must actually bundle with `effexCompiler`.
  **Exit:** the compiled valid/missing/private graphs pass their respective
  bootstrap assertions; the regression fails if emission or bootstrap
  validation is removed.

### 11. Migrate one real handler

- Convert only [the example GET greeting handler](../../apps/example-uws/src/modules/greeting/presentation/handlers/get-greeting.handlers.ts)
  to `*handle` and a direct `yield* serviceKey(GreetingService)`. Its
  [module](../../apps/example-uws/src/modules/greeting/greeting.module.ts)
  already registers the service. Keep the request/response, route annotations
  and surrounding callers intact. Keep the other CRUD/transport paths and all
  constructors not needed by this example unchanged.
- Add a named `class service access returns the greeting` test in
  [the HTTP suite](../../packages/http/test/http.test.ts) using its in-memory
  `withHttp` server harness and the real greeting module. Before bootstrap,
  hand-supply `defineInjection(() => [GreetingService])(PostGreetingHandler)`
  **in the test fixture only**: the module also registers the
  [unchanged POST handler](../../apps/example-uws/src/modules/greeting/presentation/handlers/post-greeting.handlers.ts)
  and plain Vitest doesn't emit its constructor facts. Use
  `send(app, "/greeting/?name=Ada")` with the existing HTTP test helper and
  assert 200 and `{ message: "Hello, Ada!" }`, not a fabricated context or
  an open localhost listener.
  This tests transport handoff, not compiler inference (step 10).
- **Gate:** `pnpm exec vitest run packages/http/test/http.test.ts -t "class service access returns the greeting"` plus the focused type-check of
  the handler and the new test. **Exit:** existing request/response behavior
  is unchanged through the real registered path.

### 12. Document usage and the pre-deploy check

- Update [root usage](../../README.md), the [core package reference](../PACKAGES.md)
  and [compiler guidance](../../packages/compiler/AGENTS.md) where directly
  affected. Include the plain class/direct generator example, one indirect
  example with `RequiresServices`, visibility/lifetime limits, and a
  `bootstrap`/`shutdown` check of a compiled root with its real config
  selection. Reuse the actual isolated boot cases from step 10 as the
  concrete positive/negative evidence. Don't add a new CLI, default config
  variant or global deployment dependency.
- **Gate:** `pnpm docs:check` and
  `pnpm exec oxfmt --check README.md docs/PACKAGES.md packages/compiler/AGENTS.md docs/plans/class-service-effect-access.md`.
  The docs checker doesn't scan this plan; run the relative-link check
  below too.
  **Exit:** a downstream maintainer can run the appropriate pre-deploy check
  and knows exactly which lookups it covers.

```sh
node --input-type=module <<'JS'
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
const file = "docs/plans/class-service-effect-access.md";
const source = readFileSync(file, "utf8");
const links = [...source.matchAll(/\[[^\]]+\]\((\.\.?\/[^)#]+)(?:#[^)]*)?\)/g)];
const missing = links.filter(([, path]) => !existsSync(resolve(dirname(file), path)));
if (missing.length) {
  for (const [, path] of missing) console.error(`Missing plan link: ${path}`);
  process.exitCode = 1;
} else {
  console.log(`Checked ${links.length} relative plan links`);
}
JS
```

### 13. Run final integration and performance gates

- Only after 00-12 are `PASS`, run the non-mutating equivalents of `pnpm check`
  against the complete tree. Run these separately so the known unrelated
  lint exit does not suppress later checks:
  `pnpm typecheck`, `pnpm --filter @effex/oxlint-plugin build`,
  `pnpm exec effect-tsgo oxlint --type-aware`, `pnpm test`, `pnpm build`,
  and `pnpm format:check`. Only the exact reproduced step-00 lint baseline
  may remain; report the real lint status and any remaining diagnostics.
  Any other failure blocks this gate. Do not run the auto-fixing workspace
  command and do not call the tree lint-clean if the baseline remains.
- Run `pnpm --filter @effex/example-uws build` against the fresh workspace
  packages without starting the server. With
  `rg -n -C 6 -F 'effex:invocation-services' apps/example-uws/dist -g '*.js'`,
  identify the invocation facts on `GetGreetingHandler.handle` and assert
  they reference `GreetingService`, not just that the build succeeded. This
  checks the example's real declaration-resolved imports, while the
  step-10 compiler fixtures use workspace source aliases.
- With the build from `pnpm build`, run `pnpm --filter @effex/benchmark test`
  (the verification matrix, without rebuilding the workspace). Repeat the
  scoped dispatch performance gate from step 00.
- Run the repository's timed gate with
  `pnpm --filter @effex/benchmark start` on the same built tree. This updates
  the tracked report: save that report beforehand and restore only the
  generated update after recording relevant timings in the ledger. Do not
  overwrite pre-existing edits. Preserve all prior assertions and don't claim
  a whole-application speedup from the component measurements.
- **Exit:** every isolated gate is still valid; full type-check, tests, builds,
  formatting and benchmark verification pass; no non-baseline lint findings;
  measured dispatch is within the guardrail; and the ledger contains all
  results. A failure reopens the earliest affected step; re-run its isolated
  gate before the final aggregate gate.

## Execution ledger

For each step record `Status | Files | Commands and results | Verified facts |
Important notes`. Include expected-failure evidence, not just the green case.
This table tracks implementation only; cold review of the document does not
move these statuses.

| Step | Status  | Files | Commands and results | Verified facts | Important notes |
| ---- | ------- | ----- | -------------------- | -------------- | --------------- |
| 00   | PENDING | -     | -                    | -              | -               |
| 01   | PENDING | -     | -                    | -              | -               |
| 02   | PENDING | -     | -                    | -              | -               |
| 03   | PENDING | -     | -                    | -              | -               |
| 04   | PENDING | -     | -                    | -              | -               |
| 05   | PENDING | -     | -                    | -              | -               |
| 06   | PENDING | -     | -                    | -              | -               |
| 07   | PENDING | -     | -                    | -              | -               |
| 08   | PENDING | -     | -                    | -              | -               |
| 09   | PENDING | -     | -                    | -              | -               |
| 10   | PENDING | -     | -                    | -              | -               |
| 11   | PENDING | -     | -                    | -              | -               |
| 12   | PENDING | -     | -                    | -              | -               |
| 13   | PENDING | -     | -                    | -              | -               |

## Plan review evidence

- The cold review checked stage ownership, staged rollback, semantic symbol
  resolution and the feasibility of the isolated gates. It reproduced the
  HTTP example's missing constructor facts under decorator-only Vitest and
  found the unrelated lint failures. Steps 00, 11 and 13 address those
  blockers without changing production code.
- The review also moved the dispatch cost gate to steps 07 and 08, corrected
  the target for the core package documentation, and added a check for
  declaration-resolved compiler output. None of these checks mark an
  implementation step complete.
