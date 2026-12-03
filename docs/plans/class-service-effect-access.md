# Effect access to class services

## Status and objective

This is the implementation handoff for review. Do not start implementation
until the owner approves this document or starts a session to execute it.
Steps 00-09 were executed on 2026-12-03; the [execution ledger](#execution-ledger)
records each gate.

Developers write ordinary classes and get their direct dependencies with
`yield* serviceKey(...)` instead of constructor parameters. Nothing else is
declared: no constructor, no extra decorator, and no list of indirect
dependencies.

```ts
import { Module, serviceKey, UseLayer, UseModule } from "@effex/core";
import { On, UseEvents } from "@effex/events";

class GatewayService {
  send(id: string): string {
    return `sent ${id}`;
  }
}

class PaymentService {
  *charge(id: string) {
    const gateway = yield* serviceKey(GatewayService);
    return gateway.send(id);
  }
}

class OrderService {
  *place(id: string) {
    const payment = yield* serviceKey(PaymentService);
    return yield* payment.charge(id);
  }
}

@On("order.place")
class PlaceOrderHandler {
  *handle() {
    const orders = yield* serviceKey(OrderService);
    return yield* orders.place("42");
  }
}

@Module()
@UseLayer(GatewayService)
class GatewayModule {}

@Module()
@UseModule(GatewayModule)
@UseLayer(PaymentService)
class PaymentModule {}

@Module()
@UseModule(PaymentModule)
@UseLayer(OrderService)
@UseEvents({ handlers: [PlaceOrderHandler] })
class OrderModule {}
```

Each class names only what it uses directly. The handler never learns that
`GatewayService` exists, at any depth.

## How resolution works

1. **Compile time.** The Effex compiler records each class's direct
   `serviceKey(...)` tokens as an immutable class fact, and rewrites each call
   site to `serviceKey(Token, this)` so it is tied to the instance.
2. **Bootstrap.** When Effex constructs a class provider, it adds those tokens
   to the provider's dependencies. The existing provider planner validates
   them in the **owning module** (missing, inaccessible, cycles) before
   readiness, orders acquisition, and binds each resolved value to the new
   instance once.
3. **Runtime.** `serviceKey(Token, this)` returns a reusable synchronous
   iterable, created once at bind time, whose `yield*` completes immediately
   with the bound value. Nothing reaches the Effect or `invoke` driver, and
   nothing is allocated per call: the cost is two map lookups. Dispatch, the
   lifecycle runner and the fiber context are untouched, so handlers that
   don't use `serviceKey` cost exactly what they cost today.

```text
compile    OrderService needs [PaymentService]; PaymentService needs [GatewayService]
bootstrap  GatewayModule:  new GatewayService()                      -> G
           PaymentModule:  new PaymentService()  bind PaymentService -> GatewayService = G
           OrderModule:    new OrderService()    bind OrderService   -> PaymentService = P
runtime    handler -> OrderService -> PaymentService -> GatewayService: one bound read per step
```

Shared modules are visited once, so every consumer of `PaymentService` gets
the same singleton. Imports are one-way and not transitive: a class can only
use services its own module can see, exactly like constructor injection.

## Design contract

### Public API

- `@effex/core` exports `serviceKey`. `serviceKey(Token)` takes a class or
  abstract class and returns `Context.Key<never, T>`: `yield*` gives the
  instance type, and the key adds no Effect requirement, because Effex
  satisfies it at bootstrap the same way it satisfies constructor parameters.
  The unbound key reads the Effect context, so tests can supply a fake with
  `Effect.provideService(serviceKey(Token), fake)`.
- `serviceKey(Token, receiver)` is the compiler-emitted form. If `receiver`
  was constructed by Effex, it returns the pre-built iterable for that
  binding; otherwise it returns the unbound key, which reads the Effect
  context. Both work with `yield*` in plain generators and in `Effect.gen`.
  It is public only so generated code can reuse the source file's existing
  import; applications don't write it.
- The key identifies the token's class object, not its name. Distinct classes
  with the same name don't collide. Keys are reused across applications
  sharing one core instance; values are never cached in the key.
- The token is the **registered** token: for
  `{ token: Repository, useClass: SqlRepository }`, write
  `serviceKey(Repository)`. Owner-scoped built-ins (`SettingsService`,
  `ModuleInfo`, `DIContainer`, `LoggingService`) resolve to the same per-owner
  view constructor injection gets.
- No new decorator or declaration API. Constructor injection, `inject: [...]`,
  factories and method decorators keep working unchanged.

### Binding rules

- Facts are read for class providers only: `@UseLayer(Class)`,
  `{ useClass }`, module classes, and the handlers, middleware and error
  handlers capabilities register through `context.useLayer`. Facts are read
  from the **implementation** class and every base class in its chain.
- Instances from `useFactory`, `useValue`, `useEffect` or plain `new` aren't
  bound; their calls fall back to the Effect context and fail at runtime if
  nothing provides the key. Give such classes their dependencies through the
  factory's `inject` or the constructor.
- Dependencies are bound at construction, like constructor parameters:
  replacing a provider later doesn't change an instance already built.
- A cycle fails bootstrap like constructor injection. For example, a handler
  that yields `serviceKey(EventBus)` forms a cycle with the bus that is built
  from its handlers.
- A module class with `onStartupInit` is constructed before init, so its
  facts become pre-init demands; a provider declared by an init hook can't
  satisfy them. This is the same rule constructor injection follows today.
- Instances are keyed by object identity in a core-private `WeakMap`, so
  separate applications never share bindings and nothing needs disposal.

### Compiler rules

- Recognise only the canonical `@effex/core` `serviceKey` export by symbol
  identity, including import aliases, local re-exports and namespace
  imports. Never match by identifier text.
- Analyse calls lexically inside the **bodies** of instance methods of class
  declarations, at any depth, including arrow functions, nested function
  expressions and `Effect.gen(function* () {...})` callbacks. Parameter
  initialisers are excluded, because a receiver hoisted into the body isn't
  in their scope. Where `this` is still the
  instance (method body or arrow functions), append `, this`. Inside a nested
  non-arrow function, hoist `const <receiver> = this;` as the method body's
  first statement and append `, <receiver>`. Calls inside a nested class body
  belong to that class.
- Not covered: static methods, constructors, accessors, field initialisers,
  parameter initialisers, class expressions, object-literal methods and
  module-level helpers. Their
  calls aren't rewritten and fall back to the Effect context.
- The token must resolve statically to a class or abstract class value **and**
  be referenceable from the emitted fact: its symbol is a module-level class
  declaration or import binding of the same file (a namespace import counts),
  and no scope enclosing the class declaration declares the same name. A
  method-local class or a shadowed name doesn't qualify. For any token that
  doesn't qualify in a covered position, emit a deferred diagnostic that
  throws when the class is planned as a provider, as constructor analysis
  already does. Unregistered classes are unaffected.
- Emit facts as `Symbol.for("effex:service-dependencies")` with lazy token
  references, using the same pre-lowering decorator mechanism and inner and
  outer positions as constructor facts. Generated code imports nothing.
  Preserve source maps.

### Validation before deployment

Startup fails when a covered `serviceKey` dependency is missing, inaccessible
from the owning module, or cyclic, before any start, ready or execute hook and
before any dispatch. Timing follows the existing planner:

- Facts on a module class with `onStartupInit` are pre-init demands, checked
  before init hooks run.
- Everything else, including handlers, middleware and error handlers (which
  capabilities declare during init), is checked when the combined plan is
  committed, after init hooks. Init hooks may already have run; the existing
  rollback releases what they acquired. Bootstrap validation is only pre-deployment
  coverage if the pipeline bootstraps and shuts down **the compiled target
  application** for each supported production configuration, using isolated
  external resources and without running `onApplicationExecute` or business
  dispatch. Uncovered positions listed above can still fail on first use.

### Non-goals

No owner-context projection or alias publication for callbacks, no
`RequiresServices`-style declarations, no changes to event dispatch or the
lifecycle runner, no request-scoped providers, no automatic method lifting,
and no hot-swapping of bound dependencies. Constructors are not migrated
wholesale.

## Read first and known evidence

Read [repository rules](../../AGENTS.md), [package rules](../../packages/AGENTS.md),
[core](../../packages/core/AGENTS.md), [events](../../packages/events/AGENTS.md),
[app](../../packages/app/AGENTS.md), [compiler](../../packages/compiler/AGENTS.md)
and [example rules](../../apps/AGENTS.md), plus [architecture](../ARCHITECTURE.md).
Before writing Effect code, read the installed `node_modules/effect/AGENTS.md`
in full. Use the repository toolchain (Effect 4.2.0, supported Node, pnpm
12.23.0) and the [Effect API table](./effect-adoption.md#effect-api-table).

Key code:

- [create-provider-plan.ts](../../packages/core/src/providers/create-provider-plan.ts)
  builds class plans. `methodBindings` already appends extra dependencies and
  binds them to the instance after construction; follow that pattern.
- [plan-providers.ts](../../packages/core/src/providers/plan-providers.ts) and
  [bootstrap-provider-planner.ts](../../packages/core/src/providers/bootstrap-provider-planner.ts)
  already reject missing, inaccessible and cyclic plan dependencies.
- [declarations.ts](../../packages/core/src/metadata/declarations.ts) reads
  immutable compiled facts (own, non-writable, non-configurable properties).
- [tsrs-analyzer.ts](../../packages/compiler/src/compiler/tsrs-analyzer.ts),
  [injection-edits.ts](../../packages/compiler/src/compiler/injection-edits.ts) and
  [injection-plugin.ts](../../packages/compiler/src/compiler/injection-plugin.ts)
  produce constructor facts.

A prototype on 2026-12-02 confirmed that tsrs resolves aliased `serviceKey`
calls by symbol, that a generator yielding a key works through `invoke`, and
that missing or sibling-private dependencies reject bootstrap when expressed
as provider dependencies. It used simulated facts; nothing from it is
shipped. Vitest runs [decorator lowering only](../../vitest.config.ts), so
runtime unit tests emulate compiler output (step 02) and compiler claims need
the real build harness (steps 05–07).

A dry run of the superseded design (per-callback owner projection with
`Effect.updateContext` around registered hooks) passed its functional gates
but raised registered dispatch from 2736 to about 3550 ns/op (+30%). Effect
4.2.0's `Effect.updateContext` costs about 0.5 µs even on an empty fiber, and
owner-view-first merging, empty-overlay short-circuits, shared root caches,
reused sets and whole-route wrapping didn't reduce it. **Any per-dispatch or
per-callback context swap is therefore rejected**, including a
per-execution `Context.Reference` resolved by the bus. This design resolves
at bootstrap instead and leaves dispatch untouched. A tree containing work
from that design (`stageInvocation`, `RequiresServices`, projector maps on
lifecycle stages, owner projection around event hooks) must have it removed
before step 00; none of it is reused.

A probe of this design on Effect 4.2.0 confirmed that `yield*` over the
pre-built iterable returns the value with **no yielded step**, in a plain
generator driven by core `invoke` and in `Effect.gen`. In a warmed synthetic
loop of `invoke`-driven generator handlers, the bound read measured within
0.3% of reading a constructor field (about 745 ns per invocation, before the
two map lookups the store adds). Steps 00 and 04 re-measure this through real
dispatch.

On base `d1da0c5`, non-fixing lint reports two unrelated errors:
`unicorn/no-empty-file` in `packages/utils/src/lib/type.ts` and `eslint/curly`
in `packages/utils/src/lib/every.ts`. Don't fix them in this feature, and
don't use the auto-fixing `pnpm lint`.

## Execution protocol

1. Follow steps **00–09 in order**. Only the current step may be
   `IN PROGRESS`. Before editing, verify every earlier step is `PASS` and its
   evidence still applies.
2. Run the step's gate and these common checks on files the step changed:
   - Type-check: create a temporary tsconfig that extends the absolute
     workspace `tsconfig.json`, sets `files` to the changed entries and tests
     (absolute paths), `include` and `exclude` to `[]`, and `typeRoots` to
     the workspace `node_modules/@types`. Run
     `pnpm exec effect-tsgo tsc --noEmit -p <temporary-tsconfig>`, then delete it.
   - `pnpm exec effect-tsgo oxlint --type-aware <changed-ts-files>` (no fixes).
     If the lint plugin build is missing, build only `@effex/oxlint-plugin`.
   - `pnpm exec oxfmt --check <changed-files>`.

   With a name filter, confirm the expected cases ran. Tests use local
   fixtures, shut applications down in `finally` or Effect finalizers, and
   coordinate with `Deferred` or fibers instead of sleeps.

3. Before moving on, fill the step's ledger row: status, files, exact commands
   with pass/fail counts, verified facts, and important notes (or `None`).
   Run `pnpm exec oxfmt docs/plans/class-service-effect-access.md` after each
   ledger edit. If a gate fails, record `BLOCKED` with what was tried, fix it,
   and re-run; never start the next step. If a fix changes an earlier
   contract, reopen and re-verify the affected steps. Never skip, disable or
   loosen a test to advance.
4. Preserve unrelated work, including staged changes. Don't commit unless
   asked. Apart from the step-00 baseline, don't run workspace-wide
   check/lint/test/build/format, unfiltered Vitest or the timed benchmark
   matrix until step 09. The component dispatch gate below runs at the steps
   that name it.

**Dispatch performance gate (steps 04, 07 and 09).** Run
`pnpm --filter @effex/events bench:bus` three times and record each case's
median and operation counts. Both conditions must hold:

- `registered plain dispatch` is within 10% of its step-00 median;
- `registered serviceKey read` is within 10% of
  `registered constructor read` **from the same run**.

If a check fails, alternate three runs of the current tree with three runs of
a separate worktree at the step-00 commit (with the step-00 benchmark patch);
a repeatable excess over 10% blocks the step. Fix the cost, never the
threshold, and never add per-dispatch context work. Label results as
synthetic component costs.

## Implementation steps

### 00. Record the baseline

- Record the base commit, dirty paths and tool versions. Run
  `pnpm exec vitest run packages/core/test/use-layer.test.ts packages/core/test/di-session.test.ts packages/core/test/staged-runtime.test.ts packages/app/test/handoff.test.ts packages/events/test/events.test.ts packages/compiler/test/compiler.test.ts packages/compiler/test/semantic.test.ts`.
- Run `pnpm exec effect-tsgo oxlint --type-aware packages/utils/src/lib/type.ts packages/utils/src/lib/every.ts`.
  Record the exact diagnostics. If they're already gone, step 09 requires a
  clean lint run. No other lint failure is pre-approved.
- In [the component benchmark](../../packages/events/test/event-bus.bench.test.ts),
  add gated cases that bootstrap a real application with `EventModule`,
  dispatch a fixed literal through `EventBus.dispatchEffect`, check the
  result, and shut down in `finally`. Reuse the warmed median helper and keep
  the existing cases:
  - `registered plain dispatch`: a plain handler returning a constant;
  - `registered constructor read`: a generator handler whose constructor
    receives a registered `Counter` service (declare it with
    `defineInjection` from `@effex/core/extension`, because Vitest doesn't
    run the compiler) and returns `this.counter.value`.

  Record three runs of `pnpm --filter @effex/events bench:bus`.

- Confirm `rg -n 'stageInvocation|RequiresServices' packages` finds nothing.
- Copy `apps/benchmark/REPORT.md` to a scratch path outside the repository.
  Run `pnpm build` and `pnpm --filter @effex/benchmark start`, save the
  generated report as the timing baseline outside the repository, then copy
  the original back over `apps/benchmark/REPORT.md` and confirm with
  `git diff --quiet -- apps/benchmark/REPORT.md`.
- **Exit:** the selected tests pass, no superseded-design code remains, the
  lint baseline, component medians and timing baseline are recorded, and
  `REPORT.md` is unchanged.

### 01. Add `serviceKey` and the binding store

- Add `packages/core/src/runtime/service-bindings.ts`: one value export, a
  core-private store backed by `WeakMap<object, Map<Class, Iterable>>` with
  `bind(receiver, token, value)` and `lookup(receiver, token)`. `bind` builds
  one frozen iterable per binding whose iterator is shared and whose `next()`
  always returns the same frozen `{ done: true, value }` result, so
  `yield*` returns the value without yielding and without allocating.
- Add `packages/core/src/runtime/service-key.ts` exporting `serviceKey`, and
  export it from [the core index](../../packages/core/src/index.ts). Keep a
  `WeakMap` from class to key; build keys with `Context.Service` named
  `effex/class-service/<ClassName>#<n>`. Overloads:
  `serviceKey<T>(token: Class<T>): Context.Key<never, T>` and
  `serviceKey<T>(token: Class<T>, receiver: unknown): Iterable<never, T>`
  (bound) falling back to the unbound key at runtime.
  Reject non-class input and native Effect keys with a `TypeError` that says
  to yield the native key directly.
- Add `packages/core/test/service-key.test.ts`: a provided fake is returned
  through `yield*` in `Effect.gen` and through a generator run by `invoke`;
  a bound receiver returns its bound value through `yield*` in a plain
  generator and in `Effect.gen`, and calling `next()` on a generator that
  delegates to it shows **no yielded step** before the value; repeated calls
  return the identical iterable; an unbound receiver falls back to the
  context; same-named classes get different keys; abstract classes work;
  invalid input throws. Type assertions: `yield*` gives the instance type and
  `Effect.runPromise` accepts the program without providing anything.
- **Gate:** `pnpm exec vitest run packages/core/test/service-key.test.ts` and
  the common checks. **Exit:** keys and the store work with no Effex
  registration or construction side effects.

### 02. Bind class dependencies at construction

- Add `serviceDependencies: Symbol.for("effex:service-dependencies")` to
  [coreMetadata](../../packages/core/src/metadata/metadata-keys.ts), typed as
  `{ readonly dependencies: () => readonly Token[] }`.
- In `createProviderPlan`, for `useClass` providers, read this fact from the
  implementation class and each base class via `graph.metadata`; call
  `dependencies()` lazily (a thrown deferred diagnostic propagates as a
  planning error). Deduplicate by identity and append after constructor and
  method-decorator dependencies. In `construct`, bind each value to the new
  instance with the store. Keep plans without facts unchanged.
- Add `packages/core/test/support/service-facts.ts`, a test-only helper that
  defines the fact the way the compiler will (immutable own property). Fixture
  classes call `serviceKey(Token, this)` explicitly to emulate the rewrite.
- Add `packages/core/test/class-service.test.ts`:
  - the bound value is the same instance `app.get(Token)` returns, at three
    levels of nesting;
  - a missing provider rejects bootstrap with `Missing provider`, and a
    sibling-private one with `cannot access provider`, before any start hook
    runs;
  - parent → imported child works, child → parent fails, and grandchild
    access fails unless imported directly; shared and global imports follow
    existing rules;
  - inherited facts on a base class bind for the subclass; `useClass`
    substitution reads the implementation's facts; an abstract registered
    token resolves;
  - a factory-produced instance isn't bound and falls back to the context;
  - `SettingsService` and `ModuleInfo` resolve to the owning module's view;
  - constructor parameters, `methodDependency` bindings and facts coexist on
    one class in the correct order.
- Add a receiver-grant case to [the handoff tests](../../packages/app/test/handoff.test.ts):
  a handed class can use its owner's private service through `serviceKey`.
- **Gate:** `pnpm exec vitest run packages/core/test/class-service.test.ts packages/core/test/use-layer.test.ts packages/core/test/di-session.test.ts packages/core/test/staged-runtime.test.ts packages/app/test/handoff.test.ts`
  and the common checks. **Exit:** dependencies are validated in the owning
  module, bound once, and existing provider behaviour is unchanged.

### 03. Cover module classes, dynamic registration and isolation

- Extend `class-service.test.ts`:
  - a module's start, ready and execute hooks get bound dependencies; a
    module with `onStartupInit` gets them before init, and an init-declared
    provider can't satisfy them (the planner's pre-init error, hook not run);
  - a class registered through `DIContainer.register` with facts is bound,
    and an inaccessible dependency rejects the registration;
  - two applications from the same root run concurrently with separate
    instances and bindings;
  - a startup failure caused by a missing dependency releases acquired
    resources exactly once and runs no start, ready or execute hook;
  - a cycle through facts reports the planner's cycle error.
- **Gate:** `pnpm exec vitest run packages/core/test/class-service.test.ts packages/app/test/lifecycle.test.ts packages/app/test/runtime.test.ts`
  and the common checks. **Exit:** lifecycle, rollback and dynamic
  registration follow constructor-injection semantics.

### 04. Prove capabilities need no changes

- Add `packages/events/test/class-service.test.ts` using the step-02 helper:
  - a handler, a selected middleware and a registered error handler resolve
    their own module's services; dispatch from a sibling module and from the
    host resolves the handler owner's instances, never the caller's;
  - the order/accounting example (`OrderModule` and
    `AccountingModule → RefundModule` both reaching
    `PaymentModule → GatewayModule`) yields the same `PaymentService` and
    `GatewayService` instances on both paths;
  - a handler with a missing dependency rejects startup with zero handler
    calls; a handler that yields `serviceKey(EventBus)` reports a cycle;
  - a middleware replacement resolves the replacing module's services, and
    one middleware class registered by two modules is a single instance whose
    dependency must be visible to both: visible to both starts; visible to only
    one rejects startup with `cannot access provider`.
- Confirm `git diff --stat -- packages/events/src` is empty.
- Add the `registered serviceKey read` bench case: the same handler and
  `Counter` as `registered constructor read`, but with no constructor, the
  fact defined inline as the compiler emits it, and
  `const counter = yield* serviceKey(Counter, this)`.
- **Gate:** `pnpm exec vitest run packages/events/test/class-service.test.ts packages/events/test/events.test.ts packages/events/test/nested.test.ts packages/events/test/middleware-replacements.test.ts`
  the common checks and the dispatch performance gate. **Exit:** capability
  classes are bound through the existing class-provider path with no
  event-package source changes, and the performance gate passes.

### 05. Recognise `serviceKey` calls in tsrs

- Extend [semantic analysis](../../packages/compiler/src/compiler/tsrs-analyzer.ts)
  to return, per class declaration, the direct tokens and the call-site edits
  described in [compiler rules](#compiler-rules). Resolve the canonical export
  through the `@effex/core` module symbol (`getMemberInModuleExports`) and
  compare dereferenced symbols. Keep constructor analysis unchanged.
- Add fixtures to [semantic tests](../../packages/compiler/test/semantic.test.ts):
  aliased import, local re-export, namespace import, a same-named local
  function (ignored), a repeated token (one fact), arrow and nested-function
  calls (receiver hoisting), a nested class (attributed to that class), a
  static method, a parameter-initialiser callback and a module-level helper
  (not covered), a non-class token, a method-local class token and a token
  shadowed in a scope enclosing a function-nested class (deferred
  diagnostics), and a class with no Effex usage (no facts).
- **Gate:** `pnpm exec vitest run packages/compiler/test/semantic.test.ts` and
  the common checks. **Exit:** real tsrs analysis returns exactly the expected
  tokens, edits and diagnostics.

### 06. Emit facts and prove compiled bootstrap

- Extend [source edits](../../packages/compiler/src/compiler/injection-edits.ts)
  and [the plugin](../../packages/compiler/src/compiler/injection-plugin.ts) to
  emit the class fact at the same inner and outer positions as constructor
  facts, append the receiver argument at each covered call, and insert the
  hoisted receiver where needed. Generate collision-free names as the
  existing edits do.
- Add a `class service access` group to [compiler tests](../../packages/compiler/test/compiler.test.ts)
  using the real Rolldown/tsdown harness. Direct cases must rely only on
  emitted output: no test helper, `defineInjection` or manual provisioning.
  - a compiled three-level chain dispatches through a handler and returns
    the same instances as `app.get`;
  - the shared-branch example resolves one `PaymentService`;
  - separately compiled roots with a missing and a sibling-private dependency
    reject bootstrap before any handler call;
  - an aliased import, an inherited method, a method wrapped by a decorator,
    and a call inside `Effect.gen(function* () {...})` all bind;
  - a registered class using a method-local class token fails planning with
    the deferred diagnostic;
  - generated output contains no new imports, and existing constructor-fact
    tests still pass.
- **Gate:** `pnpm exec vitest run packages/compiler/test/compiler.test.ts packages/compiler/test/semantic.test.ts`
  and the common checks. **Exit:** compiled applications validate and bind
  without any manual declaration, and the negative cases fail if emission is
  removed.

### 07. Migrate one real handler

- Convert [the example GET handler](../../apps/example-uws/src/modules/greeting/presentation/handlers/get-greeting.handlers.ts)
  to `*handle` with `yield* serviceKey(GreetingService)` and remove its
  constructor. Keep its route, schema decorators and response unchanged.
  Leave the POST handler and the [module](../../apps/example-uws/src/modules/greeting/greeting.module.ts)
  as they are.
- In the `class service access` compiler group, add
  `class service access serves the example greeting`: the fixture imports the
  real `GreetingModule` by absolute path, serves it through an in-memory
  `HttpServer` (reuse the `withHttp` and `send` pattern from
  [the HTTP tests](../../packages/http/test/http.test.ts)), requests
  `/greeting/?name=Ada`, and expects status 200 and
  `{ "message": "Hello, Ada!" }`. Extend the harness's workspace aliases with
  `@effex/schema` and `@effex/schema/http`, and its `resolveId` so every
  `effect/*` subpath is external like bare `effect`; otherwise `effect/http`
  is bundled as a second copy of Effect.
- **Gate:** `pnpm exec vitest run packages/compiler/test/compiler.test.ts -t "class service access"`,
  the common checks and the dispatch performance gate. **Exit:** the real example handler works under the
  real compiler with no manual facts.

### 08. Document the API and the pre-deploy check

- Update [README](../../README.md), [package reference](../PACKAGES.md),
  [architecture](../ARCHITECTURE.md) (compile-time wiring and DI) and
  [compiler guidance](../../packages/compiler/AGENTS.md) (the compiler now
  recognises the canonical `serviceKey` export and rewrites its call sites).
  Show the nested example, the binding and compiler limits, and a
  pre-deploy `bootstrap`/`shutdown` check of a compiled root with its
  production configuration.
- **Gate:** `pnpm docs:check`,
  `pnpm exec oxfmt --check README.md docs/PACKAGES.md docs/ARCHITECTURE.md packages/compiler/AGENTS.md docs/plans/class-service-effect-access.md`,
  and the plan link check below. **Exit:** a maintainer knows how to write,
  test and validate class services before deployment.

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

### 09. Run the final gates

- Run separately, so an earlier failure doesn't hide later results:
  `pnpm typecheck`, `pnpm --filter @effex/oxlint-plugin build`,
  `pnpm exec effect-tsgo oxlint --type-aware`, `pnpm test`, `pnpm build`
  and `pnpm format:check`. Only the exact step-00 lint baseline may remain;
  report it rather than calling the tree lint-clean.
- Run `pnpm --filter @effex/example-uws build`. Confirm with
  `rg -n -F 'effex:service-dependencies' apps/example-uws/dist -g '*.js'` and
  the surrounding code that `GetGreetingHandler` carries a fact referencing
  `GreetingService` and that its call passes the receiver.
- Run the dispatch performance gate.
- Run `pnpm --filter @effex/benchmark test`. Then save `REPORT.md` as in step
  00, run `pnpm --filter @effex/benchmark start`, compare each cell with the
  step-00 baseline, and restore `REPORT.md`. If a cell is more than 10% slower,
  rerun the timed matrix; a slowdown in both runs blocks this step. Label
  results as synthetic.
- **Exit:** every check passes except the recorded lint baseline, the example
  build carries the expected output, the dispatch performance gate passes,
  there's no repeatable timed regression over 10%, and the ledger is
  complete.

## Execution ledger

Record `Status | Files | Commands and results | Verified facts | Important
notes` for each step, including expected-failure evidence. Cold review of this
document doesn't change these statuses.

| Step | Status | Files                                                                                                                                                                                                                                                                                                                            | Commands and results                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Verified facts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Important notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 00   | PASS   | `packages/events/test/event-bus.bench.test.ts` (gated `registered plain dispatch`, `registered constructor read`)                                                                                                                                                                                                                | `git rev-parse HEAD` 4a58895, dirty `docs/plans/class-service-effect-access.md` only, Node v24.17.0, pnpm 12.23.0. `pnpm exec vitest run packages/core/test/use-layer.test.ts packages/core/test/di-session.test.ts packages/core/test/staged-runtime.test.ts packages/app/test/handoff.test.ts packages/events/test/events.test.ts packages/compiler/test/compiler.test.ts packages/compiler/test/semantic.test.ts`: 7 files, 126 passed. `pnpm exec effect-tsgo oxlint --type-aware packages/utils/src/lib/type.ts packages/utils/src/lib/every.ts`: 2 errors (`unicorn/no-empty-file` type.ts:1:1, `eslint/curly` every.ts:42:24). `pnpm --filter @effex/events bench:bus` x6 (two batches of three): plain 2022/2043/1994 then 2070/2188/2282, constructor 3254/3155/3450 then 4879/3359/3751 ns/op (n=200x30), 2 passed each. `rg -n 'stageInvocation\|RequiresServices' packages`: no match. `pnpm build`: exit 0. `pnpm --filter @effex/benchmark start`: exit 0, 10m45s, 342 samples. `git diff --quiet -- apps/benchmark/REPORT.md`: exit 0. Common checks on the bench file: tsc 0 errors, oxlint 0, oxfmt clean.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Registered handlers dispatch through `EventBus.dispatchEffect` in a bootstrapped application and return the checked result. No superseded-design code under `packages`. The lint baseline is exactly the two known errors. `REPORT.md` is byte-identical after the run.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Synthetic component and transport numbers. Load average was about 4 with heavy memory pressure, so plain dispatch moved up to 14% between batches; the gate uses the pooled step-00 medians, plain 2056 and constructor 3405 ns/op. `registered constructor read` is a yield-less sync generator (the control for the later `serviceKey read`) with a commented `eslint/require-yield` suppression. Baseline files are outside the repository in the session scratch directory (`REPORT.step00.baseline.md`).                                       |
| 01   | PASS   | `packages/core/src/runtime/service-bindings.ts`, `packages/core/src/runtime/service-key.ts`, `packages/core/src/index.ts`, `packages/core/test/service-key.test.ts`                                                                                                                                                              | `pnpm exec vitest run packages/core/test/service-key.test.ts`: 1 file, 7 passed. Common checks on the four files: `effect-tsgo tsc --noEmit` 0 errors, `effect-tsgo oxlint --type-aware` 0 findings, `oxfmt --check` clean. `pnpm --filter @effex/core build:types`: exit 0, both overloads emitted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `yield*` over a bound iterable completes on the first `next()` (`done: true`) in a plain generator, under `invoke` and in `Effect.gen`; one frozen iterable, iterator and result are reused per call; an unbound or non-object receiver returns the same key object as the one-argument form; same-named classes get distinct `effex/class-service/<Name>#<n>` keys; abstract classes and `Effect.provideService(serviceKey(Token), fake)` work; non-functions and Effect keys throw `TypeError`. Type assertions: `yield*` gives the instance, `Effect.gen` returns `Effect<number, never, never>` and `runPromise` returns `Promise<number>`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Vitest does not type-check tests; the temporary-tsconfig check caught three wrong assertions in the first draft, not an implementation defect.                                                                                                                                                                                                                                                                                                                                                                                                      |
| 02   | PASS   | `packages/core/src/metadata/metadata-keys.ts`, `packages/core/src/types/core.ts`, `packages/core/src/providers/create-provider-plan.ts`, `packages/core/test/support/service-facts.ts`, `packages/core/test/class-service.test.ts`, `packages/app/test/handoff.test.ts`                                                          | `pnpm exec vitest run packages/core/test/class-service.test.ts packages/core/test/use-layer.test.ts packages/core/test/di-session.test.ts packages/core/test/staged-runtime.test.ts packages/app/test/handoff.test.ts`: 5 files, 51 passed (9 new class-service, 1 new handoff). Common checks on the six files: `effect-tsgo tsc --noEmit` 0 errors, `effect-tsgo oxlint --type-aware` 0 findings, `oxfmt --check` clean. `pnpm --filter @effex/core build:types`: exit 0.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Class plans read `effex:service-dependencies` from the implementation class and every base class, dedupe by identity after constructor and method-decorator tokens (`[ConstructorDependency, MethodDependency, FactDependency]`, acquired in that order) and bind the resolved values at construction. Bound values are the `app.get` instances at three levels. Missing: `Missing provider: GatewayService`; sibling-private: `PaymentModule cannot access provider: GatewayService`; child to parent and grandchild without a direct import are rejected, and direct, shared and global imports are allowed; all rejections happen before start, ready and execute hooks. Inherited and `useClass` facts bind, an abstract registered token resolves, a factory instance stays unbound (`Service not found`, then the provided fake), `SettingsService` and `ModuleInfo` return the owning module's config and module, and a handed class reads its owner's private class while another importer's handler is rejected (`Customers cannot access provider: Secret`).                                                                                                                                                                                                                                              | Mutation check: with fact reading disabled, 8 of 9 class-service tests fail; only the factory fallback case passes. `serviceKey` accepts class tokens only, so fact fixtures use classes rather than `createToken` symbols. An abstract generator method needs `Generator<never, R, any>` (what a concrete generator infers) for `yield*` delegation to type-check.                                                                                                                                                                                 |
| 03   | PASS   | `packages/core/test/class-service.test.ts`                                                                                                                                                                                                                                                                                       | `pnpm exec vitest run packages/core/test/class-service.test.ts packages/app/test/lifecycle.test.ts packages/app/test/runtime.test.ts`: 3 files, 72 passed (15 class-service, 6 new). Common checks on the file: `effect-tsgo tsc --noEmit` 0 errors, `effect-tsgo oxlint --type-aware` 0 findings, `oxfmt --check` clean.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Module hooks read bound values in order: `sent init`, `sent start`, `sent ready`, `sent execute`. A module with `onStartupInit` and a fact is a pre-init demand: `Root.onStartupInit constructor requires pre-init provider GatewayService; a provider declared in an init hook cannot satisfy a pre-init dependency`, and the hook does not run. `DIContainer.register` binds a class with facts; a registration needing a grandchild-private provider fails with `Root cannot access provider: SecretService` and leaves no binding (`Missing provider: Locked`). Two applications of one root get distinct instances, and the second keeps its bindings after the first shuts down. A missing dependency found at commit, after a pre-init acquisition, gives `acquire`, `sent init`, `release` exactly once and no start, ready or execute hook. Facts report `Provider cycle: Left -> Right -> Left`.                                                                                                                                                                                                                                                                                                                                                                                                          | Mutation check repeated with the step-03 cases: with fact reading disabled, 14 of 15 class-service tests fail. An importer may use an imported module's providers, so the inaccessible `DIContainer` case needs a grandchild-private provider.                                                                                                                                                                                                                                                                                                      |
| 04   | PASS   | `packages/events/test/class-service.test.ts`, `packages/events/test/event-bus.bench.test.ts`                                                                                                                                                                                                                                     | `pnpm exec vitest run packages/events/test/class-service.test.ts packages/events/test/events.test.ts packages/events/test/nested.test.ts packages/events/test/middleware-replacements.test.ts`: 4 files, 68 passed (4 new). `git diff --stat -- packages/events/src`: empty. Common checks on the two files: `effect-tsgo tsc --noEmit` 0 errors, `effect-tsgo oxlint --type-aware` 0 findings, `oxfmt --check` clean. `pnpm --filter @effex/events bench:bus` x3: `registered plain dispatch` 1974/1960/2029 ns/op against the step-00 pooled median 2056 (-4.0%); same-run medians of five alternating 1000x10 blocks, constructor 2397/2478/2419 and `registered serviceKey read` 2437/2485/2416 (+1.7%, +0.3%, -0.1%).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | A handler, its handler middleware and its error handler read their owner's instances (`middleware:orders`, `handler:orders:Orders`, report `orders`) whether a sibling module or the host dispatches. The order and accounting paths share one `PaymentService` and one `GatewayService`, identity-equal to each other and to `app.get`. A handler with a missing dependency rejects with `Missing provider: GatewayService` after zero handler calls. A handler reading `EventBus` reports `Provider cycle: EventBus -> Selfish -> EventBus`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Synthetic component costs. With three sequential cases whichever ran last measured 15-20% faster, so the gate alternates the two handlers' blocks inside one run; steady-state blocks are equal within noise, and one JIT warm-up outlier (6912) in a constructor block did not move the median.                                                                                                                                                                                                                                                    |
| 05   | PASS   | `packages/compiler/src/compiler/tsrs-analyzer.ts`, `packages/compiler/src/compiler/service-access.ts` (new), `packages/compiler/src/types/compiler.ts`, `packages/compiler/test/semantic.test.ts`, `packages/compiler/test/fixtures/service-keys.ts`, `service-reexport.ts`, `service-tokens.ts`, `tsconfig.json` (new fixtures) | `pnpm exec vitest run packages/compiler/test/semantic.test.ts`: 1 file, 2 passed. Common checks on the seven TypeScript files: `effect-tsgo tsc --noEmit` 0 errors, `effect-tsgo oxlint --type-aware` 0 findings, `oxfmt --check` clean (the fixture tsconfig included). `packages/compiler/test/compiler.test.ts` rerun with them: 29 passed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | The canonical export is `getMemberInModuleExports` of the `@effex/core` module resolved from each file, dereferenced and compared by symbol id; a same-named local function is ignored. `PaymentService`: tokens `GatewayService`, `Repository` from direct, aliased, namespace-import, local-re-export and namespace-member calls, with one fact entry for the repeated token. `OrderService`: the method body and an arrow pass `this`; a nested function and the `Effect.gen` callback are hoisted, with one hoist at the top of `place`. `Inner` owns the calls in its body. A static method, a parameter-initialiser callback, a field initialiser, a class expression and a module-level helper are uncovered, and `Plain` gets no service access. Diagnostics: `serviceKey requires a class or abstract class token; use a factory provider`, `serviceKey token LocalService must be a module-level class or an import; use a factory provider`, `serviceKey token GatewayService is shadowed where it is read; use a factory provider`.                                                                                                                                                                                                                                                                     | tsrs `getAliasedSymbol` panics on a non-alias symbol, so every dereference is guarded. `getModeForResolutionAtIndex(file, 0)` throws for a file without resolution entries, so the mode comes from the file's first import specifier. Four mutations (text match, arrows hoisted, descending into nested classes, static methods covered) each fail the test. Fixtures use `yield* serviceKey(...)`, so they type-check and lint like real code.                                                                                                    |
| 06   | PASS   | `packages/compiler/src/compiler/injection-edits.ts`, `packages/compiler/test/compiler.test.ts` (`injection-plugin.ts` needed no change: it applies every edit `injectionEdits` returns)                                                                                                                                          | `pnpm exec vitest run packages/compiler/test/compiler.test.ts packages/compiler/test/semantic.test.ts`: 2 files, 39 passed (8 new). Common checks on the two files and `injection-plugin.ts`: `effect-tsgo tsc --noEmit` 0 errors, `effect-tsgo oxlint --type-aware` 0 findings, `oxfmt --check` clean.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Constructor-fact edits are byte-identical to the previous output (compared with `HEAD` for normal, error and name-collision cases). Compiled with Rolldown and tsdown: a handler reaches `OrderService`, `PaymentService` and `GatewayService` and returns `sent 42` plus three identity checks against `app.get`; the order and refund branches share one `PaymentService` (`sent 42`, `sent refund 7`, two identity checks); a missing dependency rejects with `Missing provider: GatewayService` and a sibling-private one with `PaymentModule cannot access provider: GatewayService`, each after zero handler calls; an aliased import, an inherited method, a decorator-wrapped method and an `Effect.gen` callback read bound values (`base 7`, `decorated 7`, `effect 7`) while an unregistered class with a method-local token is unaffected; a registered one fails with `serviceKey token Local must be a module-level class or an import; use a factory provider`. Captured module output: `effex:service-dependencies` facts at the inner and outer positions, `const __effexReceiver = this;` first in the method body, one `serviceKey(Counter, this)`, two `serviceKey(Counter, __effexReceiver)`, a trailing comma handled, the static method untouched and the import list equal to the source's. | Mutation check: with service emission disabled exactly the 8 new tests fail and the 29 existing ones pass.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 07   | PASS   | `apps/example-uws/src/modules/greeting/presentation/handlers/get-greeting.handlers.ts`, `packages/compiler/test/compiler.test.ts`                                                                                                                                                                                                | `pnpm exec vitest run packages/compiler/test/compiler.test.ts -t "class service access"`: 1 file, 9 passed, 29 skipped. Common checks on the two files: `effect-tsgo tsc --noEmit` 0 errors (the migrated handler also type-checks under the example's own tsconfig), `effect-tsgo oxlint --type-aware` 0 findings, `oxfmt --check` clean. `pnpm --filter @effex/events bench:bus` x3: `registered plain dispatch` 2036/2029/2116 ns/op against the step-00 pooled median 2056 (-1.0%); same-run medians of five alternating 1000x10 blocks, constructor 2543/2623/2532 and `registered serviceKey read` 2450/2478/2506 (-3.7%, -5.5%, -1.0%).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | The GET handler keeps its route, schema decorators and response and now reads `GreetingService` with `yield* serviceKey(GreetingService)` and no constructor; the POST handler and module are unchanged. Compiled with the real compiler, the fixture imports the real `GreetingModule` by absolute path, serves it through an in-memory `HttpServer` and gets `[200, { message: "Hello, Ada!" }]` for `/greeting/?name=Ada`. Mutation check: with service emission disabled that test fails.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | The harness gained `@effex/schema` and `@effex/schema/http` aliases, `effect/*` paths and externals, and now runs the injection plugin only on the fixture and the example application. Packages ship without facts because the workspace build runs no injection plugin; compiling the aliased package sources emitted the pre-existing inherited-constructor diagnostic for the internal `class Request extends HttpRequestHandler` in `@effex/http` and broke `HttpModule`. All 29 earlier compiler tests pass unchanged under that restriction. |
| 08   | PASS   | `README.md`, `docs/PACKAGES.md`, `docs/ARCHITECTURE.md`, `packages/compiler/AGENTS.md`, `packages/core/AGENTS.md`, `apps/example-uws/README.md`                                                                                                                                                                                  | `pnpm docs:check`: checked 6 files, all links and paths resolve. `pnpm exec oxfmt --check README.md docs/PACKAGES.md docs/ARCHITECTURE.md packages/compiler/AGENTS.md docs/plans/class-service-effect-access.md`: clean. Plan link check: Checked 33 relative plan links.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | README gained "Class services with `serviceKey`" (the nested order, payment and gateway example; the compile-time, bootstrap and runtime steps; binding rules, covered positions, token rule and testing with `Effect.provideService`), a pointer from "Class methods and Effect interop", a compiler paragraph and "Validate before deployment" (`bootstrap` then `shutdown` of the compiled root with its production configuration; `bootstrap` stops before `onApplicationExecute`). PACKAGES lists `serviceKey`, the two runtime files and `service-access.ts`. ARCHITECTURE covers the service-dependency facts, the receiver rewrite and binding at construction. Compiler guidance states the symbol-identity rule, covered positions and token rule; core guidance states how `createProviderPlan` treats the facts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Also updated `packages/core/AGENTS.md` and `apps/example-uws/README.md`, which still described the GET handler as constructor-injected.                                                                                                                                                                                                                                                                                                                                                                                                             |
| 09   | PASS   | the 30 files of steps 00-08                                                                                                                                                                                                                                                                                                      | `pnpm typecheck`: exit 0, 0 errors, 85 pre-existing unstable-API warnings. `pnpm --filter @effex/oxlint-plugin build`: exit 0. `pnpm exec effect-tsgo oxlint --type-aware`: exit 1 with exactly the step-00 baseline (`eslint/curly` every.ts:42:24, `unicorn/no-empty-file` type.ts:1:1); the tree is not lint-clean. `pnpm test`: exit 0, 102 files passed and 3 skipped, 1058 tests passed and 7 skipped (gated bench cases). `pnpm build`: exit 0. `pnpm format:check`: exit 1 on `pnpm-workspace.yaml` only; that file is byte-identical to the base commit and untouched by this work, and all 30 changed files pass `oxfmt --check`. `pnpm --filter @effex/example-uws build`: exit 0. `rg -n -F 'effex:service-dependencies' apps/example-uws/dist -g '*.js'`: 2 matches, both `dependencies: () => [GreetingService]` on `GetGreetingHandler` (inner and outer positions), with `yield* serviceKey(GreetingService, this)` in `*handle`. `pnpm --filter @effex/events bench:bus` x3: `registered plain dispatch` 2099/2007/2027 against 2056 (-1.4%); same-run medians, constructor 2674/2539/2539 and `registered serviceKey read` 2558/2526/2526 (-4.3%, -0.5%, -0.5%). `pnpm --filter @effex/benchmark test`: exit 0, 114 cells verified. Timed matrix run 1: exit 0, 10m45s, 342 samples, one Effex cell more than 10% slower (WebSocket Bare 99,060 to 88,190, -11.0%), ten matrix cells within 10%, five event-count cells more than 10% faster, DI-only -3.9%, +0.1%, -4.7%; Nest controls four slower and twelve faster by more than 10%. Rerun: exit 0, 10m32s, no Effex cell slower, WebSocket Bare 99,060 to 108,739 (+9.8%), 19 Effex and 31 control cells more than 10% faster. `git diff --quiet -- apps/benchmark/REPORT.md`: exit 0 after each run. | Every gate passes except the recorded lint baseline and the untouched workspace file's pre-existing format finding. The example build carries the expected fact and receiver. The dispatch gate passes, and no timed regression over 10% repeats: the single -11.0% cell came back +9.8% in the rerun, while the same workload in the event-count table moved +34.5% in run 1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | All numbers are synthetic. The machine ran at load average 3-4 with heavy memory pressure; per-round WebSocket Bare samples spanned 77k-116k ops/s, so the matrix is dominated by machine state and the Nest controls moved as much as Effex. Both generated reports and raw logs are kept outside the repository in the session scratch directory.                                                                                                                                                                                                 |
