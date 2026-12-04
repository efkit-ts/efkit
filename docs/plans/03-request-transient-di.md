# Plan 03: request and transient DI

**Status: plan.** Proposed work for [ROADMAP](../ROADMAP.md) item 03. First
priority. Orchestrator: [foundation 03–07](./foundation-03-07.md).

## Every task ends the same way

Do these after the task's own steps. Details are in the orchestrator's
[per-task procedure](./foundation-03-07.md#per-task-procedure).

1. Targeted tests (listed per task), then `pnpm typecheck`, `pnpm lint`,
   `pnpm exec oxfmt <changed files>`, `pnpm format:check`, `pnpm docs:check`.
2. Benchmark gate when listed
   ([procedure](./foundation-03-07.md#benchmark-gate); record the baseline
   **before** editing).
3. Docs edits listed per task.
4. ROADMAP: set the item 03 status paragraph to the task's **Status line**
   ([rules](./foundation-03-07.md#updating-the-roadmap)).
5. Adoption: `node .agents/skills/effect-api-table/scripts/refresh.mjs`, add
   the task's decision note, then `refresh.mjs --check`
   ([rules](./foundation-03-07.md#updating-the-adoption-tracker)).
6. `git add <this task's files>` and `git commit` with the task's message and
   `Roadmap 03.x.` in the body. `git status --short` must be empty afterwards.

## Background

- Provider shapes are in
  [types/core.ts](../../packages/core/src/types/core.ts): `ClassProvider`,
  `ValueProvider`, `FactoryProvider` and `EffectProvider` share
  `ProviderLifecycle<T>`; `LayerProvider`; `ProviderPlan`.
- [create-provider-plan.ts](../../packages/core/src/providers/create-provider-plan.ts)
  builds a plan. A class's compiled `serviceKey` tokens (`serviceDependencies`)
  and method-decorator tokens (`methodBindings`) become `dependencies`.
  `construct(values)` binds each value to the new instance
  (`serviceBindings.bind`), so a bound `yield* serviceKey(X)` completes
  synchronously.
- [plan-providers.ts](../../packages/core/src/providers/plan-providers.ts)
  validates and orders plans (`orderPlans`: missing, access, cycles).
- Singletons acquire in `createAcquisition().acquire` in
  [effect-runtime-resources.ts](../../packages/core/src/services/effect-runtime-resources.ts)
  through `providerLayer` in
  [effect-provider-layer.ts](../../packages/core/src/services/effect-provider-layer.ts).
  Dynamic registration acquires in `acquireRegistration` in
  [effect-runtime-session.ts](../../packages/core/src/services/effect-runtime-session.ts).
  `app.get`, hook `module.get` and `DIContainer.resolve` all go through
  `resolveProvider` in that file.
- Every lifecycle execution (each event dispatch) gets a fresh store and a
  `Scope` provided as `Scope.Scope`
  ([compile-lifecycle.ts](../../packages/core/src/runtime/compile-lifecycle.ts)).
- Tests that bootstrap applications live in `packages/app/test` (core cannot
  depend on app). **Vitest does not run the compiler's `serviceKey` rewrite.**
  Test fixtures must emulate it. Write `yield* serviceKey(Token, this)` (with
  the receiver) in fixture methods, and declare the class's facts with
  `serviceFacts(Class, Token, ...)` from
  [service-facts.ts](../../packages/app/test/support/service-facts.ts). Event
  tests outside `packages/app` define the facts the same way, with
  `Object.defineProperty(Class, Symbol.for("efkit:service-dependencies"), { value: Object.freeze({ dependencies: () => [Token] }) })`,
  as [mikro-orm.test.ts](../../packages/mikro-orm/test/mikro-orm.test.ts)
  does. See [class-service.test.ts](../../packages/app/test/class-service.test.ts)
  for complete examples, and use `invoke` from `@efkit/core` to run a service
  method: `Effect.runPromise(invoke(() => app.get(Orders).twice()))`. Every
  `serviceKey(X)` in a test snippet below means `serviceKey(X, this)` plus
  facts.

**Design.** A non-singleton provider commits an internal `ScopedProvider`
object as its binding value instead of a constructed value. A `ScopedProvider`
has a `resolve` Effect. The transient `resolve` builds a new value on every
run; the request `resolve` returns the value cached in the active operation.
When a class is constructed and a `serviceKey` dependency's value is a
`ScopedProvider`, the instance is bound to that `resolve` Effect instead of a
value, so each `yield* serviceKey(Draft)` resolves lazily. The singleton
acquisition path never sees a `ScopedProvider` and is unchanged. Operations are
marked by a fiber reference that `OperationScope.run` installs and the EventBus
calls for each top-level dispatch.

## 03.1 Declare and validate provider lifetimes

**Goal.** `lifetime?: "singleton" | "request" | "transient"` on class, factory
and Effect providers, defaulting to `"singleton"`. Every validation rule is
enforced. A valid non-singleton provider fails at acquisition with "not
implemented yet". 03.2 and 03.3 remove that guard.

**Steps.**

1. [types/core.ts](../../packages/core/src/types/core.ts):
   - Add `export type ProviderLifetime = "singleton" | "request" | "transient";`.
   - Add `readonly lifetime?: ProviderLifetime;` to `interface ProviderLifecycle<T>`.
   - Add `readonly lifetime?: never;` to `ValueProvider` and `LayerProvider`.
   - Add to `ProviderPlan`: `readonly lifetime: ProviderLifetime;` and
     `readonly lazy?: ReadonlySet<Token>;`. `lazy` holds the `serviceKey`
     tokens that are not also method-binding tokens.
2. Export `ProviderLifetime` next to the other provider types in
   [index.ts](../../packages/core/src/index.ts) and
   [contracts.ts](../../packages/core/src/contracts.ts). Find them with
   `grep -n "ClassProvider" packages/core/src/*.ts`.
3. [validate-provider.ts](../../packages/core/src/providers/validate-provider.ts),
   after the existing checks:

   ```ts
   const lifetime = (provider as { readonly lifetime?: unknown }).lifetime;
   if (lifetime !== undefined) {
     if (lifetime !== "singleton" && lifetime !== "request" && lifetime !== "transient") {
       throw new TypeError(
         `Provider ${tokenName(provider.token)} lifetime must be "singleton", "request" or "transient"`,
       );
     }
     if (lifetime !== "singleton" && ("useValue" in provider || "useLayer" in provider)) {
       throw new TypeError(
         `Provider ${tokenName(provider.token)}: value and Layer providers are singletons`,
       );
     }
     if (lifetime !== "singleton" && Context.isKey(provider.token)) {
       throw new TypeError(
         `Provider ${tokenName(provider.token)}: Effect service key providers are singletons`,
       );
     }
   }
   ```

4. [create-provider-plan.ts](../../packages/core/src/providers/create-provider-plan.ts):
   - `const lifetime = provider.lifetime ?? "singleton";`
   - If `moduleTokens.has(provider.token) && lifetime !== "singleton"`, throw
     ``new Error(`Module ${tokenName(provider.token)} must be a singleton`)``
     (import `tokenName` from `./token-name.js`).
   - For class providers:
     `const lazy = new Set(services.filter((token) => !bindings.some((binding) => binding.token === token)));`
   - Return `lifetime` and, when `lazy.size > 0`, `lazy` in the plan.
   - Run `pnpm typecheck`. Every other object literal that builds a
     `ProviderPlan` now errors; give each `lifetime: "singleton"`.
5. `orderPlans` in [plan-providers.ts](../../packages/core/src/providers/plan-providers.ts),
   inside the dependency loop after the access check, before `visit(dependency)`:

   ```ts
   if (
     plan.lifetime === "singleton" &&
     target.lifetime !== "singleton" &&
     !plan.lazy?.has(dependency)
   ) {
     throw new Error(
       `${name(plan.provider.token)} is a singleton and cannot inject ${target.lifetime} provider ${name(dependency)}; read it with yield* serviceKey(...) in a class method or give the consumer a ${target.lifetime} lifetime`,
     );
   }
   ```

   Keep cycle detection on every edge. A singleton A that lazily reads request
   R while R reads A is still rejected as `Provider cycle`.

6. `prepareRegistration` in
   [effect-runtime-session.ts](../../packages/core/src/services/effect-runtime-session.ts),
   first statement after the `closed` check:

   ```ts
   if ((provider.lifetime ?? "singleton") !== "singleton") {
     throw new Error(`Dynamic provider ${tokenName(provider.token)} must be a singleton`);
   }
   ```

7. `finish` in
   [effect-runtime-resources.ts](../../packages/core/src/services/effect-runtime-resources.ts),
   `loggerInstalls` loop, after `needed` is computed: if any plan in `needed`
   has `lifetime !== "singleton"`, fail with
   ``new Error(`Logger factory cannot inject ${plan.lifetime} provider ${tokenName(plan.provider.token)}`)``.
8. Temporary guard at the start of `acquire(plan)` in the same file, removed
   in 03.2 and 03.3:

   ```ts
   const acquire = (plan: ProviderPlan) =>
     Effect.gen(function* () {
       if (plan.lifetime !== "singleton") {
         return yield* Effect.fail(
           new Error(
             `Provider ${tokenName(plan.provider.token)}: lifetime "${plan.lifetime}" is not implemented yet`,
           ),
         );
       }
       // ...existing body unchanged
     });
   ```

**Tests.** New `packages/app/test/provider-lifetime.test.ts`. Use `bootstrap`
from `@efkit/app/host`, assert rejections with
`await expect(bootstrap(Root)).rejects.toThrow(...)`, and call
`app.shutdown()` in `finally` for successful bootstraps.

1. `useValue` with `lifetime: "request"`. Write the provider object with
   `// @ts-expect-error` to prove the type rejects it, then assert the runtime
   error `value and Layer providers are singletons`.
2. `lifetime: "forever" as never` rejects with `lifetime must be`.
3. A provider keyed by a `Context.Service` key with `lifetime: "transient"`
   rejects with `Effect service key providers are singletons`.
4. A singleton `useFactory` with `inject: [Work]`, where `Work` has
   `lifetime: "request"`, rejects with `cannot inject request provider`.
5. Dynamic: in an `onStartupStart(module)` hook,
   `yield* module.get(DIContainer).register({ token: X, useClass: X, lifetime: "transient" })`
   fails with `must be a singleton`. Check how hooks reach `DIContainer` in
   existing tests (`grep -rn "register(" packages/app/test | head`).
6. A singleton class whose method reads `yield* serviceKey(Work)` with `Work`
   request-scoped passes validation and fails with `not implemented yet`.
   03.3 replaces this case.

**Command.** `pnpm vitest run packages/app/test packages/core/test`.

**Docs.** None. Lifetimes are not usable yet.

**Status line.** `**Status.** Done: 03.1. Next: 03.2. Plan: [03](./plans/03-request-transient-di.md).`

**Adoption.** Refresh (no new module). Add under **In use** in the decision
notes:

> **Provider lifetimes:** providers declare `lifetime` (`singleton` by
> default). Lifetimes are validated when provider plans are built; request and
> transient support follows in the next tasks.

**Commit.** `feat(core): declare and validate provider lifetimes`

## 03.2 Transient providers

**Goal.** `lifetime: "transient"` builds a new value on every resolution.
Disposable transients need a caller-owned Effect scope.

**Benchmark gate.** `bench:di`. Record the baseline before editing.

**Steps.**

1. Pure move first. Move the private `acquireProvider` and `disposeProvider`
   out of [effect-provider-layer.ts](../../packages/core/src/services/effect-provider-layer.ts)
   into `packages/core/src/providers/acquire-provider.ts` and
   `packages/core/src/providers/dispose-provider.ts`, one export each,
   unchanged. Import them back. Run `pnpm vitest run packages/core/test packages/app/test`.
   It must pass before you continue.
2. `packages/core/src/providers/scoped-provider.ts`:

   ```ts
   import type { Effect } from "effect";
   import type { Token } from "../types/core.js";

   /** The binding of a request or transient provider: resolved per read, never an Effect context value. */
   export class ScopedProvider {
     constructor(
       readonly token: Token,
       readonly lifetime: "request" | "transient",
       readonly resolve: Effect.Effect<unknown, unknown>,
     ) {}
   }
   ```

3. `packages/core/src/providers/scoped-resolution.ts`, exporting
   `createScopedProvider(plan, readDependency, memo): ScopedProvider`.
   `readDependency` has the same type as in `effect-provider-layer.ts`. 03.3
   adds the request branch. Sketch, to verify against the code:

   ```ts
   export function createScopedProvider(
     plan: ProviderPlan,
     readDependency: ReadDependency,
     memo: Layer.MemoMap,
   ): ScopedProvider {
     const name = tokenName(plan.provider.token);
     const disposable =
       plan.provider.dispose !== undefined || plan.provider.useEffect !== undefined;
     const dependencies = Effect.gen(function* () {
       const values = plan.dependencies.map((token) => readDependency(token, plan.owners));
       if (!plan.provider.useClass) {
         // Factories and Effects receive values; classes bind a ScopedProvider lazily.
         for (let index = 0; index < values.length; index++) {
           const value = values[index];
           if (value instanceof ScopedProvider) {
             values[index] = yield* value.resolve;
           }
         }
       }
       return values;
     });
     // Dependencies resolve inside `scope` too: a disposable transient injected into a
     // request provider must live as long as the operation, not the child dispatch.
     const build = (scope: Scope.Scope) =>
       Scope.provide(
         Effect.flatMap(dependencies, (values) =>
           Effect.tap(acquireProvider(plan, values, memo), (value) =>
             disposable ? Scope.addFinalizer(scope, disposeProvider(plan, value)) : Effect.void,
           ),
         ),
         scope,
       );
     const transient = Effect.withFiber((fiber) => {
       if (!disposable) {
         return Effect.flatMap(dependencies, (values) => acquireProvider(plan, values, memo));
       }
       const scope = Context.getOption(fiber.context, Scope.Scope);
       return Option.isSome(scope)
         ? build(scope.value)
         : Effect.fail(
             new Error(
               `${name} is a disposable transient provider; read it inside an Effect scope`,
             ),
           );
     });
     return new ScopedProvider(
       plan.provider.token,
       "transient",
       transient as Effect.Effect<unknown, unknown>,
     );
   }
   ```

   Check `Context.getOption`, `Scope.provide` and `Scope.addFinalizer` in
   `node_modules/effect/src`. Keep `build` as a separate helper so the
   function stays under the cognitive-complexity limit. Export the
   `ReadDependency` type from a `types/` file if both files need it.

4. [service-bindings.ts](../../packages/core/src/runtime/service-bindings.ts):
   add a method that stores an Effect in the same map `bind` uses:

   ```ts
   /** Binds a lazily resolved dependency: `yield*` runs `effect` in the caller's fiber. */
   bindEffect(receiver: object, token: object, effect: Effect.Effect<unknown, unknown>): void {
     let bindings = this.#instances.get(receiver);
     if (!bindings) {
       bindings = new Map();
       this.#instances.set(receiver, bindings);
     }
     bindings.set(token, effect as unknown as Iterable<never, unknown>);
   }
   ```

5. `construct` in [create-provider-plan.ts](../../packages/core/src/providers/create-provider-plan.ts):
   - In `services.forEach`: when the value is `instanceof ScopedProvider`,
     call `serviceBindings.bindEffect(instance, token, value.resolve)`;
     otherwise call `bind` as today.
   - In `bindings.forEach`: when the value is a `ScopedProvider`, throw
     ``new TypeError(`${useClass.name} method dependency ${tokenName(binding.token)} must be a singleton`)``.
     Plan validation keeps singletons from reaching this; scoped consumers
     with method bindings are rejected here.
6. `acquire(plan)` in [effect-runtime-resources.ts](../../packages/core/src/services/effect-runtime-resources.ts):
   keep the 03.1 guard for `"request"` only, and add before it:

   ```ts
   if (plan.lifetime === "transient") {
     session.commit(plan, createScopedProvider(plan, session.readDependency, memo));
     committed.set(plan.provider.token, plan);
     return;
   }
   ```

   Do not add the value to `provided`.

7. Keep `ScopedProvider` out of Effect contexts. In
   [effect-runtime-session.ts](../../packages/core/src/services/effect-runtime-session.ts),
   find every place that turns bindings into a `Context` (`contextForOwners`,
   `projectContext`, `nativeBindings`, `layerContext` callers) or a fast-path
   cache (`trackCommitted`). Skip bindings whose `value instanceof
   ScopedProvider`, except in `bindings` and `resolveProvider`, which must keep
   returning the object. Check that `validateLayerBinding` accepts it.
8. Reject synchronous reads. In `runtimeServices`, wrap `get` and `getFor`:

   ```ts
   function readValue<T>(token: Token<T>, value: unknown): T {
     if (value instanceof ScopedProvider) {
       throw new Error(
         `${tokenName(token)} has ${value.lifetime} lifetime; read it with yield* serviceKey(...) or DIContainer.resolve`,
       );
     }
     return value as T;
   }
   ```

9. `attachContainers`, `resolve`: when `resolveProvider` returns a
   `ScopedProvider`, return its `resolve` Effect and do not store it in the
   `resolved` memo.

**Tests.** Add to `packages/app/test/provider-lifetime.test.ts`:

1. `@UseLayer({ token: Draft, useClass: Draft, lifetime: "transient" })`, and
   a singleton `Orders` with
   `*twice() { const first = yield* serviceKey(Draft); const second = yield* serviceKey(Draft); return [first, second] as const; }`.
   The two instances are distinct and a construction counter equals 2.
2. `app.get(Draft)` throws `has transient lifetime`.
3. A transient `useFactory` read twice through `DIContainer.resolve` yields
   distinct values.
4. A disposable transient (`dispose: (value) => disposed.push(value)`) read
   twice inside `Effect.scoped(...)` is disposed in reverse acquisition order
   when the scope closes. The same read without a scope fails with
   `is a disposable transient provider`.
5. A transient class that reads a singleton gets the instance `app.get`
   returns.
6. A transient class with a method-decorator dependency on another transient
   is rejected with `must be a singleton` at first read. Skip this case if no
   test helper declares method dependencies; then note it in the commit body.

**Command.** `pnpm vitest run packages/app/test packages/core/test`.

**Docs.**

- [README.md](../../README.md), section `## Layer declarations`: add
  `### Provider lifetimes`. Cover the `lifetime` option and its singleton
  default; transient semantics with the `Draft` example; reads through
  `serviceKey`, factory `inject` lists of scoped consumers, and
  `DIContainer.resolve`; the rejected forms from 03.1; and the
  disposable-transient scope rule. Do not mention request yet.
- [ARCHITECTURE.md](../ARCHITECTURE.md), "Dependency injection": replace
  "Providers are eager application singletons." with "Singleton providers are
  the default and acquire eagerly; transient providers build a value on every
  read."

**Status line.** `**Status.** Done: 03.1, 03.2. Next: 03.3. Plan: [03](./plans/03-request-transient-di.md).`

**Adoption.** Refresh (no new module). Replace the 03.1 note with:

> **Provider lifetimes:** providers declare `lifetime` (`singleton` by
> default). A transient provider commits a binding whose `Effect` builds a
> value on each read; Efkit-constructed instances bind that `Effect` so
> `yield*` runs it in the caller's fiber. Disposable transients register
> their disposal on the caller's `Scope`.

**Commit.** `feat(core): add transient provider lifetime`

## 03.3 Request providers and `OperationScope`

**Goal.** `lifetime: "request"` resolves once per operation. Concurrent first
reads share one acquisition, and values release when the operation ends. Core
exposes the boundary as the fixed app service `OperationScope`.

**Benchmark gate.** `bench:di`.

**Steps.**

1. Contract `packages/core/src/contracts/abstracts/operation-scope.ts`:

   ```ts
   import type { Effect } from "effect";

   export abstract class OperationScope {
     /**
      * Runs `effect` as one operation: request providers resolve once and
      * release when it ends. An active operation is reused.
      */
     abstract run<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R>;
   }
   ```

   Export it wherever `DIContainer` is exported
   (`grep -n "DIContainer" packages/core/src/index.ts packages/core/src/contracts.ts`).

2. `packages/core/src/types/operation.ts`:
   `export interface Operation { readonly scope: Scope.Closeable; readonly cache: Map<object, Deferred.Deferred<unknown, unknown>>; }`
   (type-only imports).
3. `packages/core/src/services/current-operation.ts`, modeled on
   [current-lifecycle-context.ts](../../packages/core/src/services/current-lifecycle-context.ts):

   ```ts
   export const CurrentOperation = Context.Reference<Operation | undefined>(
     "efkit/CurrentOperation",
     { defaultValue: () => undefined },
   );
   ```

4. `packages/core/src/services/effect-operation-scope.ts`:

   ```ts
   export class EffectOperationScope extends OperationScope {
     #enabled = false;

     enable(): void {
       this.#enabled = true;
     }

     run<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
       if (!this.#enabled) {
         return effect;
       }
       return Effect.withFiber((fiber) => {
         if (fiber.getRef(CurrentOperation)) {
           return effect;
         }
         const operation: Operation = { scope: Scope.makeUnsafe(), cache: new Map() };
         return Effect.onExitPrimitive(
           Effect.provideService(effect, CurrentOperation, operation),
           (exit) => Scope.closeUnsafe(operation.scope, exit),
         );
       });
     }
   }
   ```

   This mirrors `compileLifecycle` in
   [compile-lifecycle.ts](../../packages/core/src/runtime/compile-lifecycle.ts).
   Keep its exact `onExitPrimitive`/`closeUnsafe` pattern so the operation
   waits for its finalizers.

5. Register the default in `#defaults` in
   [default-module-composer.ts](../../packages/core/src/services/default-module-composer.ts):
   `{ token: OperationScope, useFactory: () => new EffectOperationScope() },`.
   Defaults become fixed, read-only app services automatically.
6. Enable it at the end of `finish` in
   [effect-runtime-resources.ts](../../packages/core/src/services/effect-runtime-resources.ts),
   before `session.attach(...)`. Do **not** guard on the `bootstrap` flag.
   Applications acquire through the staged acquisition created with
   `bootstrap = true` (`createAcquisition(..., true)`) and call
   `acquisition.finish(finalDefinition)` on it, so a `!bootstrap` check would
   never enable operations:

   ```ts
   if (definition.providers.some((plan) => plan.lifetime === "request")) {
     const key = keys.get(OperationScope);
     const operations = key ? Context.get(provided, key) : undefined;
     if (operations instanceof EffectOperationScope) {
       operations.enable();
     }
   }
   ```

7. Request branch in `createScopedProvider` (03.2 step 3). Return
   `new ScopedProvider(token, "request", request)` when
   `plan.lifetime === "request"`:

   ```ts
   const request: Effect.Effect<unknown, unknown> = Effect.withFiber((fiber) => {
     const operation = fiber.getRef(CurrentOperation);
     return operation
       ? shared(operation)
       : Effect.fail(
           new Error(
             `${name} has request lifetime and needs an active operation; dispatch through EventBus or run the work with OperationScope.run`,
           ),
         );
   });
   ```

   `shared(operation)` uses the `ScopedProvider` instance as the cache key.
   Create the instance first and assign `resolve` through a closure variable.

   - If `operation.cache` has a `Deferred` for the key, return
     `Deferred.await(existing)`. If it fails with an interrupt-only cause
     (`Cause.hasInterruptsOnly`) and the cache no longer holds `existing`,
     retry `shared(operation)`. Otherwise propagate the cause.
   - Otherwise create `Deferred.makeUnsafe<unknown, unknown>()`, store it, run
     `build(operation.scope)`, and in `Effect.onExit` delete the cache entry
     when the exit is a failure, then `Deferred.done(deferred, exit)`. Failures
     are never cached, so the next read retries.

   `build` already provides the operation scope to `useEffect` and registers
   `dispose`, so release order is reverse acquisition.

8. In `acquire(plan)`, replace the remaining 03.1 guard. Request plans commit
   `createScopedProvider(...)` exactly like transient plans. The guard is now
   gone.

**Tests.** Add to `packages/app/test/provider-lifetime.test.ts`, with
`const operations = app.get(OperationScope)`. Replace 03.1 case 6 with case 2
below.

1. Request `OrderWork` read twice inside one `operations.run(...)` returns one
   instance. Two separate runs return two instances.
2. A singleton method reading `OrderWork` outside `run` fails with
   `needs an active operation`.
3. Concurrent first reads: a `useEffect` request provider that sleeps
   `"10 millis"` and counts constructions. Inside one run,
   `Effect.all([read, read], { concurrency: "unbounded" })` constructs once
   and returns identical values.
4. Release: a request provider with `dispose` is disposed when `run`
   succeeds, when it fails, and when its fiber is interrupted. For
   interruption: `Effect.runFork(operations.run(program))`, wait on a
   `Deferred` that the factory completes, `Fiber.interrupt`, then assert
   disposal.
5. Failures are not cached: a factory that throws on its first call. In one
   run, the first read fails (`Effect.exit`) and the second succeeds.
6. Roadmap example: singleton `Inventory` whose `*reserve()` reads
   `serviceKey(OrderWork)`. Inside one run, `inventory.reserve()` and a direct
   read through another singleton method see the same `OrderWork`.
7. Request factory with `inject: [Draft]` (transient) gets a new `Draft` per
   operation.
8. No request providers: `expect(operations.run(effect)).toBe(effect)`.

**Command.** `pnpm vitest run packages/app/test packages/core/test`.

**Docs.**

- README `### Provider lifetimes`: request semantics, `OperationScope.run`,
  the missing-operation error, concurrent sharing, release at operation end,
  failures not cached, and the rejected lazy cycle.
- README `### Dynamic dependency injection`: dynamic providers are singletons.
- [packages/core/AGENTS.md](../../packages/core/AGENTS.md), "DI and
  resources": replace "Use one Effect-backed binding store with eager
  application singletons." with "Use one Effect-backed binding store.
  Singletons are eager and the default; request and transient providers commit
  a scoped binding that resolves per operation or per read and never enters an
  Effect context."
- [PACKAGES.md](../PACKAGES.md), `@efkit/core`: list `OperationScope` and
  `services/effect-operation-scope.ts`.

**Status line.** `**Status.** Done: 03.1–03.3. Next: 03.4. Plan: [03](./plans/03-request-transient-di.md).`

**Adoption.** Refresh (no new module). Add under **In use** in the decision
notes:

> **Request-scoped providers:** `OperationScope` keeps a per-operation cache
> in a `Context.Reference` (`CurrentOperation`), shares concurrent first
> acquisitions with `Deferred`, and releases values with the operation's
> `Scope`. Only request-scoped resolutions read the reference; applications
> without request providers never install it.

**Commit.** `feat(core): add request provider lifetime and OperationScope`

## 03.4 EventBus admits operations

**Goal.** Every top-level dispatch is one operation: normal, prepared, message
and transport dispatch, so HTTP, gRPC, CLI, messaging and tasks. Nested and
child dispatches share it, and independent dispatches get their own.
Applications without request providers keep the current path.

**Benchmark gate.** `bench:bus`, then `pnpm benchmark:verify`.

**Steps.**

1. [event-bus.ts](../../packages/events/src/services/event-bus.ts): add a 7th
   constructor parameter `private readonly operations?: OperationScope`.
   Import the type from `@efkit/core/contracts`.
2. [prepare-event-bus.ts](../../packages/events/src/events/prepare-event-bus.ts):
   add `readonly operations?: BusParameters[6];` to `PreparedBusOptions` and
   pass `options.operations` as the 7th argument.
3. [build-event-bus.ts](../../packages/events/src/events/build-event-bus.ts):
   add `readonly operations?: OperationScope;` to `EventBusPlan` and pass it to
   `prepareEventBus`.
4. [configure-events.ts](../../packages/events/src/events/configure-events.ts):

   ```ts
   inject: [LifecycleRunner, OperationScope, ...tokens],
   useFactory: (runner: LifecycleRunner, operations: OperationScope, ...instances: unknown[]) =>
     buildEventBus(
       { runner, operations, tokens, descriptors, eventModule, groups, errors, root },
       instances,
     ),
   ```

5. In `#runRoute`, change `return route.execute((store) => { ... });` to:

   ```ts
   const execution = route.execute((store) => {
     /* unchanged body */
   });
   return parent === undefined && this.operations ? this.operations.run(execution) : execution;
   ```

   `#dispatchChildRoute` always has a parent and stays unchanged. Children run
   on the caller's fiber and inherit `CurrentOperation`.

**Tests.** New `packages/events/test/request-lifetime.test.ts`. Setup as in
[events.test.ts](../../packages/events/test/events.test.ts): `@On`,
`EventModule.configure(() => ({ handlers: [...] }))`, `bootstrap`,
`app.get(EventBus)`. Handlers read the bus with `yield* serviceKey(EventBus)`.

1. Handler `place` reads `OrderWork` twice and runs
   `yield* bus.dispatchEffect("reserve")`. Handler `reserve` reads `OrderWork`.
   All three reads return one instance.
2. Two sequential `dispatchEffect("place")` calls see different instances.
   Two concurrent ones (`Effect.all`, unbounded) see different instances.
3. A disposable request provider is disposed before `dispatchEffect` resolves,
   after success and after a handler failure.
4. Interrupting a running dispatch disposes the request value.
5. `bus.drain()` resolves only after request cleanup of an in-flight dispatch.
6. Scope of injected dependencies: a request `useFactory` with
   `inject: [Resource]`, where `Resource` is a disposable transient, is first
   resolved inside the child `reserve` dispatch. After the child completes,
   the parent handler reads the request value again. Its `Resource` is not
   yet disposed. It is disposed when the top-level dispatch ends.
7. Through `bootstrap`, without the test calling `enable()`: test 1 passes,
   which proves operations are enabled on the real startup path.

**Command.** `pnpm vitest run packages/events packages/app/test/provider-lifetime.test.ts`.

**Docs.**

- README `### Provider lifetimes`: every EventBus dispatch is one operation
  (HTTP request, gRPC call, CLI command, message, task run), and nested
  dispatch shares it.
- [ARCHITECTURE.md](../ARCHITECTURE.md), "Events and middleware": add "Each
  top-level dispatch runs as one DI operation; nested dispatches share it."

**Status line.** `**Status.** Done. Plan: [03](./plans/03-request-transient-di.md).`
Also change the mermaid node to `n03["03 DI lifetimes (done)"]`.

**Adoption.** Refresh. Append to the 03.3 note: "EventBus runs each top-level
dispatch in `OperationScope.run`."

**Commit.** `feat(events): run each top-level dispatch as one DI operation`
