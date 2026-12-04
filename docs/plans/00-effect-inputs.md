# Plan 00: unified Effect inputs

**Status: plan.** Proposed work for [ROADMAP](../ROADMAP.md) item 00. It runs
first, before item 03. Orchestrator: [foundation 00–07](./foundation-00-07.md).
Read the orchestrator's [Before the first task](./foundation-00-07.md#before-the-first-task)
and [Per-task procedure](./foundation-00-07.md#per-task-procedure) first; every
task below ends with that procedure.

## The contract

Item 00 makes inputs simpler. It adds no new concept for users.

1. **One provider shape.** `UseLayer({ token, use, dispose?, replace? })`.
   `use` is a value, a class, or a generator (sync or async). There is no
   `useClass`, `useValue`, `useFactory`, `useEffect` or `inject`.
2. **One options shape.** `Module.configure(options)` and every capability
   decorator take `LazyOptions<T>`: a value or a generator. There is no
   `{ inject, useFactory }` and no second `inject` argument.
3. **Dependencies are read, never listed.** A generator reads what it needs
   with `yield* serviceKey(Token)` (class or symbol token) or `yield* Key`
   (native Effect key). Core sees each read while the generator runs,
   acquires that provider on the spot, and hands the value back. Nobody
   writes a dependency list, not users, not library authors, not tests.
4. **Decorators record, the application runs.** A decorator only stores the
   input. Bootstrap runs factories, so every missing, hidden or cyclic
   dependency fails at startup, before any traffic.
5. **`createDecorator`** builds capability decorators, so each one takes its
   static part and its `LazyOptions` the same way.
6. **Speed.** Factories run only during acquisition and bootstrap. Dispatch
   code is not touched.

```ts
@Module()
@UseLayer({ token: Settings, use: { url: "memory:", origins: ["https://a.test"] } })
@UseLayer({ token: Orders, use: Orders }) // a class, constructed with zero arguments
@UseLayer({
  token: Mailer,
  *use() {
    const settings = yield* serviceKey(Settings);
    return makeMailer(settings);
  },
})
@UseHttp({ handlers: [OrderRoutes] }, function* () {
  return { cors: { allowedOrigins: (yield* serviceKey(Settings)).origins } };
})
@UseModule(
  MailModule.configure(function* () {
    return (yield* serviceKey(Settings)).mail;
  }),
)
class AppModule {}
```

A capability package builds its decorator once:

```ts
export const UseRetry = createDecorator<RetryOptions, { readonly name: string | symbol }>({
  name: "UseRetry",
  input: "statics-first",
  check: validateOptions, // value options: at decoration; generator options: at bootstrap
  decorate: (options, { name }) => [
    UseLayer({
      token: policyToken(name),
      *use() {
        return yield* options; // the resolved, checked options
      },
    }),
  ],
});

@UseRetry({ name: "payments" }, { times: 3 })
@UseRetry({ name: "search" }, function* () {
  return (yield* serviceKey(Settings)).retry;
})
```

## Rules every task follows

1. **Classification.** Core's `classifyInput(input, position)` decides once:
   1. A `Lazy` handle (00.2) is a factory, unless it holds a known value.
   2. A generator or async generator function is a factory. Detect it with
      `Object.getPrototypeOf(input) === Object.getPrototypeOf(function* () {})`
      or the same comparison against `async function* () {}`.
   3. In the `use` position only, a class is a class provider. A class is a
      function for which `/^class[\s{]/.test(Function.prototype.toString.call(input))`
      (tsrs emits native ES2022 classes).
   4. Anything else is the **value**: objects, primitives, plain and async
      functions, and Effects.

   A factory's result is never reclassified. To provide a class or a
   generator function as a value, return it from a generator:
   `*use() { return SomeClass; }`.

2. **The factory driver.** Core runs a factory with its own driver,
   `runFactory(factory, host)`, written next to `invoke` but
   separate from it (`invoke` sits on the dispatch path and does not
   change). For each value the generator yields:
   - a `Context` key (what `serviceKey(...)` and native keys are): call
     `host.resolve(token)`, where `token` is the class or symbol behind a
     `serviceKey` key, or the native key itself. Send the value back into the
     generator, and add `[key, value]` to the factory's own context, so later
     helper Effects in the same factory see it;
   - a `Lazy` handle: run its input with the same driver and `resolve`, and
     send back the result;
   - anything else: drive it the way `invoke` does (Effects run in the
     current fiber with the factory's context; Promises are awaited).

   A thrown error or failed Effect ends the factory with that error,
   unchanged.

3. **The resolver.** `host.resolve(token)` is supplied by the caller:
   - **Bootstrap.** `ensure(token, consumer)` in `createAcquisition`: find
     the token's plan in the acquisition's plan index; before init (option
     factories, init-hook preparation) a missing plan is first demanded
     through `startup.planner.demand(..., true)`, which also gives the
     existing pre-init errors. Then check that the consumer can access it
     (same check and message as `orderPlans`), acquire it (memoized,
     cycle-checked, step 8 of 00.1) and return its value. A token with no
     plan falls back to `session.readDependency(token, owners)` (native
     Layers, built-in services), whose missing-provider error stands.
   - **After startup** (dynamic registration): read the committed value.

4. **Helper reads.** A helper Effect called inside a factory (for example
   `repository(Person, "people")`) reads the factory's context directly; the
   driver does not see inside it. It finds a provider the factory already
   read, or an Effect-key provider already acquired. When it dies with
   Effect's `ServiceNotFoundError` (`Context.isServiceNotFoundError`) whose
   `key` belongs to a token core manages (`host.managed(key)`), the driver
   replaces that defect with
   `` `${subject} reads ${tokenName(token)} inside a helper before it is acquired; read it directly in the factory first (yield* serviceKey(Token) or yield* Key)` ``.

5. **Scope.** A provider factory runs where singleton acquisition already
   runs: in the owner module's projected context and the provider's scope,
   so `Effect.acquireRelease` inside it releases with the provider. Module
   option factories run in the startup scope, which closes after startup;
   they may read services but must not own long-lived resources.

6. **Decorator shape.** A decorator with static parts (read at decoration:
   handlers, routes, middleware, error handlers, adapter definitions, names)
   and a lazy part takes them as **separate arguments**:
   `input: "statics-first"` when the static part is required
   (`UseHttp({ handlers }, options?)`), `input: "options-first"` when it is
   optional (`UseMikroOrm(options, { name }?)`).

7. **Adapter makers keep static options.** Makers such as `ws`, `kafka`,
   `redis`, `apollo` or `bullMqTasks` derive mounts, channels or settings at
   decoration time. Their options stay plain values and a DI-driven
   connection stays a token (`connection: RedisToken`), as today; only their
   internal providers move to `use`. The makers that already accept
   `{ inject, useFactory }` (`grpcServer`, `pinoAdapter`, `consolaAdapter`,
   and `serverProvider` under them) take `LazyOptions`.

8. **No compatibility layer.** Nothing is published yet. A task that
   introduces a new form deletes the old one in the same commit and migrates
   every caller, so no old and new shapes ever coexist: no aliases, no
   transitional types, no `?: never` fields.

9. **A task that changes a signature updates every caller in the same
   commit**: packages, apps, templates under `apps/efkit/templates`, compiler
   fixtures, tests and Markdown examples. Find them with
   `grep -rn "<Name>(" packages apps README.md docs --include=*.ts --include=*.tsx --include=*.hbs --include=*.md`,
   excluding `docs/plans`, `node_modules` and `dist`.

10. **Class services are unchanged.** Class methods keep the compiler's
    bound `serviceKey` fast path and class facts. Tests keep writing
    `serviceKey(Token, this)` plus `serviceFacts(...)` for class fixtures, as
    today. Only factories change.

## Background

Paths are under `packages/core/src` unless stated.

- **Providers.** [types/core.ts](../../packages/core/src/types/core.ts)
  defines `Token`, `ClassProvider`, `ValueProvider`, `FactoryProvider`,
  `EffectProvider`, `LayerProvider`, `Provider`, `ConfiguredModule`
  (~line 103) and `LoggerInstall` (~line 91).
  [normalize-layer.ts](../../packages/core/src/providers/normalize-layer.ts)
  turns `UseLayer` arguments into a provider and
  [validate-provider.ts](../../packages/core/src/providers/validate-provider.ts)
  checks there is exactly one binding.
  [create-provider-plan.ts](../../packages/core/src/providers/create-provider-plan.ts)
  builds `ProviderPlan` (`dependencies` from `inject`, or from class facts
  and method bindings, plus `construct`).
  [plan-providers.ts](../../packages/core/src/providers/plan-providers.ts)
  (`orderPlans`) and
  [bootstrap-provider-planner.ts](../../packages/core/src/providers/bootstrap-provider-planner.ts)
  (`demand`) order and validate plans.
- **Acquisition.** `acquireProvider` and `disposeProvider` in
  [effect-provider-layer.ts](../../packages/core/src/services/effect-provider-layer.ts)
  build and release values; `providerLayer` wraps them. `createAcquisition`
  in [effect-runtime-resources.ts](../../packages/core/src/services/effect-runtime-resources.ts)
  holds `allocate`, the memoized `acquire(plan)` and `finish` (logger
  installs, then every remaining plan); `prepareEffect` (~line 240) demands
  `options.inject` tokens, acquires them, then calls `resolveModuleOptions`.
  Dynamic registration acquires in `acquireRegistration` in
  [effect-runtime-session.ts](../../packages/core/src/services/effect-runtime-session.ts),
  whose `resolveProvider` (~line 254) performs access checks.
- **Module options.** Each module's static `configure(factory, ...inject)`
  returns `{ module, factory, inject? }`;
  [lazy-options.ts](../../packages/core/src/composition/lazy-options.ts)
  (`lazyModule`) builds it from today's `LazyOptions`.
  [use-module.ts](../../packages/core/src/decorators/use-module.ts) validates
  and stores a frozen, branded copy that
  [is-configured-module.ts](../../packages/core/src/composition/is-configured-module.ts)
  recognizes. `resolveModuleOptions` in
  [resolve-module-options.ts](../../packages/core/src/composition/resolve-module-options.ts)
  is synchronous; `compose` and `inspectModuleGraph` (used by
  [schema-generate.ts](../../packages/schema-cli/src/commands/schema-generate.ts))
  call it statically and defer injected factories (`deferInjected`).
- **Logger installs.** `LoggerInstall { inject?, useFactory }` is staged by
  `LoggingService.stageInstall`, queued in
  [declaration-queue.ts](../../packages/core/src/composition/declaration-queue.ts),
  validated by `validateNativeInjections` and
  [validate-application-dependencies.ts](../../packages/core/src/providers/validate-application-dependencies.ts),
  and run in `finish` before ordinary providers.
- **Generators.** [runtime/invoke.ts](../../packages/core/src/runtime/invoke.ts)
  drives sync and async generators, Promises and Effects, and maps yielded
  keys to `Effect.service(key)`. Read it before writing the driver.
- **`serviceKey`** ([runtime/service-key.ts](../../packages/core/src/runtime/service-key.ts))
  accepts classes only, throws for Effect keys, and caches one
  `Context.Service` key per class (`efkit/class-service/<Name>#<n>`).
- **Effect.** `Effect.catchCause`, `Cause.findDefect` and the
  `Service not found: <key>` error (Context.ts ~line 1833) exist in
  `node_modules/effect/src`. Read `node_modules/effect/AGENTS.md` first.

## Decorator inventory

Every exported decorator and maker, the task that migrates it, and its shape
afterwards. Static decorators keep their signature; their internal
`X.configure(() => value)` calls become `X.configure(value)`.

| Package            | Export(s)                                                   | Task | After 00                                                                                                     |
| ------------------ | ----------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------ |
| core               | `UseLayer`                                                  | 00.1 | `{ token, use }`; shorthands `UseLayer(token, value)`, `UseLayer(Class)`, `UseLayer(layer)` stay             |
| core               | `UseModule`, `ProviderModule.configure`                     | 00.3 | `UseModule(Module.configure(LazyOptions))`; `ProviderModule.configure(value)`                                |
| events             | `UseEvents`, `EventModule.configure`                        | 00.3 | options-first `UseEvents(options?)`                                                                          |
| http               | `UseHttp`, `HttpModule.configure`                           | 00.3 | statics-first `UseHttp({ handlers, errorHandlers?, middleware?, responseValidation? }, serverOptions?)`      |
| cli                | `UseCli`, `CliModule.configure`                             | 00.3 | options-first `UseCli(options)`                                                                              |
| health             | `UseHealth`, `UseHealthService`, `HealthModule.configure`   | 00.3 | options-first `UseHealth(probes?, { path?, livePath?, readyPath? }?)`; `UseHealthService(options)`           |
| logger             | `UseLogger`, `LoggerModule.configure`, core `LoggerInstall` | 00.3 | options-first `UseLogger(options)`; `Logger`, `Layer` and Effect shorthands stay                             |
| logger-pino        | `pinoAdapter`                                               | 00.3 | `pinoAdapter(options: LazyOptions<PinoAdapterOptions>, token?)`                                              |
| logger-consola     | `consolaAdapter`                                            | 00.3 | `consolaAdapter(options: LazyOptions<ConsolaAdapterOptions>, token?)`                                        |
| cache              | `UseCache`, `memory`                                        | 00.3 | statics-first `UseCache({ adapter, policies }, defaults?)`; each policy has `options: LazyOptions<…>`        |
| cache-redis        | `redis`                                                     | 00.3 | static options; internal provider uses `use`                                                                 |
| rate-limit         | `UseRateLimit`                                              | 00.3 | statics-first `UseRateLimit(policy, quota)`                                                                  |
| retry              | `UseRetry`                                                  | 00.3 | statics-first `UseRetry({ name }, options)`                                                                  |
| mikro-orm          | `UseMikroOrm`, `UseRepository`                              | 00.3 | options-first `UseMikroOrm(options)`; `UseRepository` unchanged                                              |
| client             | `UseClient`, `ClientDefinition`                             | 00.3 | `UseClient` unchanged; `ClientDefinition` is `{ acquire: LazyOptions<T>, intercept? }` (no `inject`)         |
| client-fetch       | `fetchClient`, `fetchApi`                                   | 00.3 | static options; `acquire` is a generator                                                                     |
| client-grpc        | `grpcClient`                                                | 00.3 | static options; `acquire` is a generator                                                                     |
| client-kafka       | `kafkaClient`                                               | 00.3 | static options (driver token or instance); `acquire` is a generator                                          |
| rpc                | `UseRpc`, `RpcModule.configure`, `serverProvider`           | 00.3 | `UseRpc` static; `serverProvider(token, options: LazyOptions<…>, config)`                                    |
| rpc-grpc           | `UseGrpc`, `grpcServer`                                     | 00.3 | statics-first `UseGrpc({ handlers, errorHandlers?, middleware? }, serverOptions)`; `grpcServer(LazyOptions)` |
| rpc-trpc           | `UseTrpc`, `trpcServer`                                     | 00.3 | statics-first `UseTrpc({ handlers, errorHandlers?, middleware? }, serverOptions?)`; `trpcServer` static      |
| graphql            | `UseGraphql`                                                | 00.3 | static                                                                                                       |
| graphql-apollo     | `apollo`                                                    | 00.3 | static options; internal provider uses `use`                                                                 |
| graphql-yoga       | `yoga`                                                      | 00.3 | static options; internal provider uses `use`                                                                 |
| messaging          | `UseMessaging`, `MessagingModule.configure`                 | 00.3 | static                                                                                                       |
| messaging-ws       | `UseWS`, `ws`                                               | 00.3 | static; internal provider uses `use`                                                                         |
| messaging-socketio | `socketio`                                                  | 00.3 | static options (server token or instance); internal provider uses `use`                                      |
| messaging-kafka    | `kafka`                                                     | 00.3 | static options (driver token or instance); internal provider uses `use`                                      |
| tasks              | `UseTasks`, `TaskModule.configure`, `inProcessTasks`        | 00.3 | static                                                                                                       |
| tasks-bullmq       | `bullMqTasks`                                               | 00.3 | static options (connection token or instance); internal providers use `use`                                  |
| tasks-agenda       | `agendaTasks`                                               | 00.3 | static options (backend token or instance); internal providers use `use`                                     |
| schema-cli         | `UseSchemaCli`                                              | 00.3 | static                                                                                                       |
| events             | `UseMiddleware`, `@On`, `@OnStage`, `@Middleware`, routes   | —    | unchanged                                                                                                    |
| rate-limit         | `UseRateLimiter`                                            | —    | unchanged (takes a `Layer`)                                                                                  |
| client             | `messagingClient`                                           | —    | unchanged (returns a facade, not a provider)                                                                 |

Provider declarations (`useClass`, `useValue`, `useFactory`, `useEffect`,
`inject` on providers) are migrated everywhere in 00.1; options and
decorator signatures everywhere in 00.3.

## 00.1 `use` providers and the factory driver

**Goal.** `UseLayer({ token, use })` is the only provider shape besides
Layer providers. It takes a value, a class or a generator, and bootstrap
discovers each factory's dependencies while it runs. Every provider
declaration in the repository is migrated, and the class, value, factory
and Effect provider kinds are deleted.

**Benchmark gate.** `bench:di`, `bench:bus`, then `pnpm benchmark:verify`.

**Steps.**

1. **`serviceKey` reads any token.** In
   [service-key.ts](../../packages/core/src/runtime/service-key.ts):
   - Add, **first** among the overloads,
     `serviceKey<I, T>(token: Context.Key<I, T>): Context.Key<I, T>`, which
     returns the key itself. It must come before the class overload, because
     a class-style `Context.Service` key also matches `Class<T>`. Delete the
     throw for `Context.isKey` and update the test that asserts its message
     (`grep -rn "yield the native Effect service key directly" packages/*/test`)
     to assert the key is returned.
   - Add `serviceKey<T>(token: TypedToken<T>): Context.Key<never, T>`, backed
     by a second cache `Map<symbol, Context.Key<never, unknown>>` with key id
     `` `efkit/token-service/${token.description ?? "token"}#${sequence++}` ``.
   - Keep a reverse map from each created key's id (`key.key`) to its token
     and export `tokenOfServiceKey(id: string): Token | undefined` from a new
     file `runtime/service-key-token.ts` (internal; not in a public barrel).
     Move the two caches into that file if one value export per file
     requires it.
   - The receiver form (second argument) stays class-only.
2. **Provider type.** In types/core.ts, delete `ClassProvider`,
   `ValueProvider`, `FactoryProvider` and `EffectProvider`, and add:

   ```ts
   export interface LazyGenerator<T> {
     (): Generator<unknown, T, unknown> | AsyncGenerator<unknown, T, unknown>;
   }
   export interface UseProvider<T = unknown> extends ProviderLifecycle<T>, ProviderRegistration {
     readonly token: Token<T>;
     readonly use: T | ServiceClass<T> | LazyGenerator<T>;
   }
   export type Provider<T = unknown> = UseProvider<T> | LayerProvider;
   ```

   Delete `readonly useLayer?: never;` from `ProviderLifecycle`, and remove
   the `useClass`/`useValue`/`useFactory`/`useEffect`/`dispose` fields from
   `LayerProvider`; it keeps `token`, `useLayer` and `replace`. Distinguish the two kinds with `"useLayer" in provider`.
   Export `LazyGenerator` and `UseProvider` where `FactoryProvider` was
   exported (`grep -n "FactoryProvider" packages/core/src/*.ts`) and remove
   the deleted names from those barrels.

3. **Classification.** Create `runtime/classify-input.ts` exporting
   `classifyInput(input: unknown, position: "use" | "options")` per
   [rule 1](#rules-every-task-follows). It returns
   `{ kind: "value", value }`, `{ kind: "class", service }` (only for
   `"use"`) or `{ kind: "factory", run }`. Export the type `ClassifiedInput`.
   00.2 adds the `Lazy` branch.
4. **Driver.** Create `runtime/run-factory.ts`:

   ```ts
   export interface FactoryHost {
     /** Acquires (if needed) and returns the value for a read token. */
     resolve(token: Token): Effect.Effect<unknown, unknown>;
     /** The token core manages under this Effect key id, if any. */
     managed(id: string): Token | undefined;
     /** Names the factory in errors: a provider token name, a module name or "logger install". */
     readonly subject: string;
   }

   export function runFactory<T>(
     run: LazyGenerator<T>,
     host: FactoryHost,
   ): Effect.Effect<T, unknown, unknown>;
   ```

   Follow [rule 2](#rules-every-task-follows) and [rule 4](#rules-every-task-follows):
   - Copy the generator-stepping structure of `invoke` (sync and async
     iterators, `next`/`throw`, Promises), replacing its key branch: a
     yielded value with `Context.isKey(value)` maps to
     `token = tokenOfServiceKey(value.key) ?? value`, then
     `host.resolve(token)`.
   - Keep `provided`, a `Context` that starts empty; after each resolved key,
     `provided = Context.add(provided, key, value)`. Run every other yielded
     Effect with
     `Effect.updateContext(effect, (context) => Context.merge(context, provided))`.
   - Wrap each yielded Effect with `Effect.catchCause`: if
     `Cause.findDefect(cause)` succeeds with a defect for which
     `Context.isServiceNotFoundError(defect)` holds and
     `host.managed(defect.key)` returns a token, fail with the rule 4
     message for that token; otherwise `Effect.failCause(cause)`. Check the
     exact `Result` API of `findDefect` in `node_modules/effect/src/Cause.ts`.
   - Keep the function under the cognitive-complexity limit by extracting
     `step` and `onYield` helpers in the same file.

5. **Validation.** In
   [validate-provider.ts](../../packages/core/src/providers/validate-provider.ts),
   a provider must have exactly one of `use` and `useLayer`. Reject the
   deleted fields with
   ``TypeError(`Provider ${tokenName(token)}: use "use" (a value, class or generator) or "useLayer"`)``
   so stale JavaScript callers get a clear error.
6. **Planning.** In
   [create-provider-plan.ts](../../packages/core/src/providers/create-provider-plan.ts),
   classify `use` and store `readonly input?: ClassifiedInput` on
   `ProviderPlan` (absent for Layer providers):
   - `class`: replace `const useClass = provider.useClass;` with
     `const useClass = input?.kind === "class" ? input.service : undefined;`,
     so the zero-argument check, class facts, method bindings and `construct`
     apply unchanged;
   - `value` and `factory`: `dependencies: []`. Factory dependencies are
     discovered at acquisition.
7. **Acquisition.** Give `acquireProvider` a fourth parameter
   `host: Omit<FactoryHost, "subject">`, keep its `useLayer` branch, and replace the
   `useEffect`, `useClass`, `useFactory` and `useValue` branches with:

   ```ts
   const input = plan.input;
   if (input?.kind === "factory") {
     return runFactory(input.run, { ...host, subject: tokenName(plan.provider.token) });
   }
   if (input?.kind === "value") {
     return Effect.succeed(input.value);
   }
   if (input?.kind === "class") {
     return call(() =>
       plan.construct ? plan.construct(dependencies) : Reflect.construct(input.service, []),
     );
   }
   ```

   `providerLayer` takes and forwards `host`. In `disposeProvider`,
   replace `!("useValue" in provider)` with `plan.input?.kind !== "value"`
   (a `use` value is externally owned).

8. **Acquisition with discovery** (`createAcquisition` in
   effect-runtime-resources.ts, [rule 3](#rules-every-task-follows)).
   - **Plan index.** Add `const planned = new Map<Token, ProviderPlan>()`
     and `const byKeyId = new Map<string, Token>()`. `allocate(plans)` also
     sets `planned.set(plan.provider.token, plan)` and, for an Effect-key
     token, `byKeyId.set(token.key, token)`. `finish` and `prepareEffect`
     already call `allocate` for every plan they acquire.
   - **`managed(id)`** returns `tokenOfServiceKey(id) ?? byKeyId.get(id)`.
   - **Pre-init demand.** Add a mutable
     `let demand: ((token: Token, consumer: ProviderPlan | ModuleClass) => readonly ProviderPlan[]) | undefined`
     with a setter on the returned acquisition. `prepareEffect` sets it to
     `(token, consumer) => startup.planner.demand([{ owner, token, requester }], true)`
     (owner: the consumer module, or the plan's first owner; requester:
     `` `${tokenName(consumer)} factory` ``), and clears it before calling
     `finish`.
   - **Cycle stack.** `acquire(plan)` itself checks and maintains
     `const acquiring: Token[] = []`: before building anything, if
     `plan.provider.token` is already in `acquiring`, fail with the
     `Provider cycle:` message `orderPlans` uses (the stack slice from that
     token, plus the token). Push the token, and pop it in
     `Effect.ensuring`, so root acquisitions from `finish` and nested ones
     share one stack and a cycle is reported before either side runs twice.
   - **`ensure(token, consumer)`**: look up `planned.get(token)`; if absent
     and `demand` is set, `allocate(demand(token, consumer))` and look again.
     With a plan: check access with `canAccessProvider` for each consumer
     owner (throw the message `orderPlans` uses), `yield* acquire(target)`,
     and return `session.readDependency(token, consumer.owners)`. Without a
     plan: `Effect.try(() => session.readDependency(token, consumer.owners))`.
     Class-fact `dependencies` of a plan are acquired the same way, through
     `ensure`, at the start of `acquire(plan)`.
   - **Release order.** Today `acquire` builds into the application
     `scope`, which registers a provider's release when its build _starts_,
     so a provider acquired from inside another's factory would be released
     first. Instead, build each provider into its own
     `const child = Scope.makeUnsafe()` and, only after the build succeeds,
     register `Scope.addFinalizer(scope, (exit) => Scope.close(child, exit))`
     on the application scope. On failure, close `child` with the failure
     exit before propagating. Releases then run in reverse _completion_
     order: a consumer is always released before what it read.
   - `acquire(plan)` passes `{ resolve: (token) => ensure(token, plan), managed }`
     as the host to `providerLayer`.
   - `consumer` is a `ProviderPlan` (its `owners`) or a `ModuleClass`
     (owners `new Set([module])`, used by option factories and logger
     installs in 00.3). Return `ensure`, `managed` and the `demand` setter
     from `createAcquisition`, next to `allocate`, `acquire` and `finish`.
   - In `acquireRegistration` (dynamic registration, after startup), pass
     `{ resolve: (token) => Effect.try({ try: () => resolveProvider(state, scopes, token, plan.owners), catch: (error) => error }), managed }`,
     with `managed` built the same way from the session's committed tokens.
   - Every provider-kind access found by
     `grep -rnE "provider\.(useClass|useValue|useFactory|useEffect|inject)\b|\"(useValue|useClass|useFactory|useEffect)\" in provider" packages/core/src`:
     rewrite it in terms of `plan.input` or `"useLayer" in provider`. Leave
     option-factory code (`options.useFactory`, `LoggerInstall`) alone; 00.3
     replaces it. List each change in the commit body.
9. **`UseLayer` shorthands.** In `normalizeLayer`, `UseLayer(token, value)`
   keeps its unconditional value meaning: produce `{ token, use: value }`
   when `classifyInput(value, "use").kind === "value"`, otherwise
   `{ token, use: function* () { return value; } }`. `UseLayer(Class)`
   becomes `{ token: Class, use: Class }`. `UseLayer(layer)` is unchanged.
10. **Migrate every provider declaration** in packages, apps, templates
    (`apps/efkit/templates`), compiler fixtures, tests and Markdown, with
    the provider part of the [migration recipe](#migration-recipe). This
    includes core's `#defaults` in
    [default-module-composer.ts](../../packages/core/src/services/default-module-composer.ts),
    `module.useLayer(...)` and `DIContainer.register(...)` calls, adapter
    definitions' `provider` objects and the EventBus provider in
    [configure-events.ts](../../packages/events/src/events/configure-events.ts).
    **Seed defaults that re-provide an ambient key** (`ApplicationConfig`,
    `ConfigService` → `ConfigService.key`, `LoggingService` →
    `LoggingService.key`, `References.CurrentLoggers`) must not read through
    the resolver, because a provider with that key exists and the read
    would cycle. Give them a private core helper
    `ambient(key) = Effect.map(Effect.context<never>(), (context) => Context.get(context, key))`
    and write `*use() { return yield* ambient(ApplicationConfig); }`.
    (`Effect.service(key)` is not enough: in Effect 4.2.0 it yields the key
    itself, which the driver would resolve.) The alias providers
    (`ConfigService.key` reading `ConfigService`, and so on) read their
    class token with `yield* serviceKey(...)` as usual.
    Options (`{ inject, useFactory }` on decorators, `configure(factory, inject)`,
    `LoggerInstall`, `ClientDefinition`, cache policies) stay as they are
    until 00.3. When an options factory feeds a provider (for example
    `UseMikroOrm` calling `options.useFactory(...dependencies)` inside its
    provider), keep calling it from the new generator:
    `*use() { const values = []; for (const token of inject) values.push(yield* serviceKey(token)); return f(...values); }`.
11. **Compiler boundary.** The compiler rewrites `serviceKey` calls at any
    depth inside class methods and records them as the class's facts
    ([service-access.ts](../../packages/compiler/src/compiler/service-access.ts),
    `serviceUses`). A factory written inside a method (for example
    `module.useLayer({ token, *use() { … } })` in an init hook) must stay a
    factory: its reads belong to the factory, not the class. In `serviceUses`'
    `visit`, return without visiting when the node is:
    - a method declaration named `use`, or a property assignment named `use`
      whose initializer is a function expression, inside an object literal
      that also has a `token` property; or
    - a generator function expression passed as a call argument whose
      resolved parameter type is core's `LazyGenerator` or `LazyOptions`
      (resolve the signature with the `Checker`, as `isServiceKey` resolves
      the canonical symbol). `Effect.gen(function* () { … })` arguments are
      not skipped, because their parameter type is Effect's own.

    Add compiler fixtures: an init hook declaring
    `module.useLayer({ token: A, *use() { return yield* serviceKey(B); } })`
    emits no facts and no receiver for `B`; an `Effect.gen` body in a method
    still does.

12. Afterwards
    `grep -rnE "\b(useClass|useValue|useEffect)\b|useFactory: " packages apps README.md --include=*.ts --include=*.tsx --include=*.hbs --include=*.md`
    prints only: option-factory uses that 00.3 replaces (`useFactory` and
    `inject` inside decorator options, `configure`, logger options, cache
    policies, client definitions); the rejection guard and its test in
    validate-provider; and `node_modules`/`dist`.

**Tests.** Create `packages/app/test/use-provider.test.ts`, modeled on an
existing provider test (`grep -ln "useFactory" packages/app/test/*.test.ts | head -3`).
Write factories as plain generators.

1. **Each kind resolves:** a value; a class with `serviceFacts`; a generator
   reading `yield* serviceKey(Settings)`, `yield* SomeEffectKey` and
   `yield* serviceKey(symbolToken)`; an async generator with `await`.
2. **Discovery orders acquisition:** a factory reading a factory provider
   declared after it resolves, and a factory reading a class whose own
   dependency is another factory resolves.
3. **Errors at bootstrap**, with core's existing messages: a missing
   provider, a provider only a sibling module can access, and a cycle
   between two factories (`Provider cycle: A -> B -> A`).
4. **Helper reads:** a factory that calls a helper `Effect.gen` reading
   `yield* EffectKey` after the factory read `EffectKey` itself works; the
   same helper without the direct read, where `EffectKey`'s provider is
   declared later, fails with the rule 4 message.
5. **Values stay values:** `use: () => 1` resolves to the function;
   `use: Effect.succeed(1)` resolves to the Effect, not run;
   `UseLayer(token, SomeClass)` and `UseLayer(token, function* () {})`
   resolve to the class and the generator function.
6. **Scoped resources:** a generator using `yield* Effect.acquireRelease(…)`
   releases at `app.shutdown()`.
7. **Init-hook and dynamic providers:** `module.useLayer({ token, *use() {…} })`
   in an init hook resolves, and so does a factory registered through
   `DIContainer.register` after startup.
8. **Release order:** a factory `A` reading factory `B` (both with
   `dispose` pushing their names): `app.shutdown()` releases `A` before `B`;
   with a third provider failing at bootstrap, the same order holds for the
   already acquired ones. A shared dependency read by two consumers is
   released after both.
9. **No double start:** factories `A` and `B` reading each other fail with
   `Provider cycle: A -> B -> A` and each factory body ran at most once.
10. **Seeds:** `app.get(ConfigService)`, `ApplicationConfig` and the logging
    service resolve exactly as before (the existing app tests cover them;
    they must pass unchanged).
11. **`serviceKey`:** `serviceKey(key) === key` for an Effect key, with
    `expectTypeOf` showing `Context.Key<Greeting, { text: string }>` for a
    class-style key; the same symbol gives the same key twice.

**Command.** `pnpm vitest run packages/app/test/use-provider.test.ts packages/core/test packages/compiler`, then `pnpm check`.

**Docs.**

- README `## Layer declarations`: the `use` form with value, class and
  generator examples, rule 1 in two sentences, and that dependencies are
  read inside the generator, discovered at bootstrap.
- [ARCHITECTURE.md](../ARCHITECTURE.md) "Dependency injection": factories
  run at acquisition; core acquires each provider a factory reads, with the
  same access and cycle checks as class dependencies.

- [packages/core/AGENTS.md](../../packages/core/AGENTS.md): replace "Use an
  explicit factory with `inject` when construction requires arguments" with
  "Use a `use` generator when construction requires dependencies"; reword
  the `useEffect`/`useFactory` scope sentence to "A `use` generator runs in
  the provider's resource scope; its result is never reinterpreted".
- README, ARCHITECTURE, PACKAGES, AGENT-GUIDE and package READMEs: every
  provider example uses `use`.

**Status line.** `**Status.** Done: 00.1. Next: 00.2. Plan: [00](./plans/00-effect-inputs.md).`

**Adoption.** Refresh. Add under **In use** in the decision notes:

> **Unified Effect inputs:** provider and option factories are generators.
> Core drives them itself; each yielded `Context` key is resolved by
> acquiring that provider on demand, in the owner module's `Context` and the
> provider's `Scope`. Dispatch does not use this driver.

**Commit.** `refactor!: replace provider kinds with use providers`

## 00.2 `Lazy` and `createDecorator`

**Goal.** Core has the `Lazy<T>` handle, `lazy` and `createDecorator`. They
are new API with no callers outside core yet; 00.3 moves every decorator
onto them.

**Steps.**

1. **Types.** In
   [types/lazy-options.ts](../../packages/core/src/types/lazy-options.ts)
   add the `Lazy<T>` interface next to today's types:

   ```ts
   /** Options as given to a decorator; `yield* options` inside a factory gives the resolved value. */
   export interface Lazy<T> extends Iterable<unknown, T, unknown> {
     /** The value when the input was a plain value; undefined for a generator. */
     readonly known: { readonly value: T } | undefined;
   }
   ```

   Export `Lazy` from `@efkit/core` and `@efkit/core/extension`.

2. **`lazy`.** Create `runtime/lazy.ts` exporting
   `lazy<T>(input: T | LazyGenerator<T> | Lazy<T>): Lazy<T>`. A `Lazy` input
   is returned as is. Otherwise create an instance of a private class holding
   the input, whose `known` is `{ value }` when `classifyInput(input, "options")`
   is a value, and whose iterator is
   `*[Symbol.iterator]() { return (yield this) as T; }`. Export a type guard
   `isLazy(value)` from `runtime/is-lazy.ts` for the driver and the
   classifier. Export `lazy` from `@efkit/core/extension`.
3. **Driver and classifier.** `classifyInput` treats a `Lazy` with `known`
   as that value, and other `Lazy` values as factories whose run is
   `function* () { return yield* handle; }`. `runFactory` handles a yielded
   `Lazy` per [rule 2](#rules-every-task-follows): `known` sends back
   `known.value`; otherwise it runs the held generator with the same
   `resolve` and sends back the result.
4. **`createDecorator`.** Create `decorators/create-decorator.ts`:

   ```ts
   type ModuleDecorator = (target: ModuleClass) => void;
   type Input<T> = T | LazyGenerator<T> | Lazy<T>;

   export interface DecoratorDefinition<Options, Statics, Resolved> {
     /** Used in error messages, for example "UseRetry". */
     readonly name: string;
     readonly input: "statics-first" | "options-first";
     /** Options used when the call omits them. Without it, omitted options throw. */
     readonly defaults?: Options;
     /** Normalizes or rejects options: at decoration for values, at bootstrap for generators. */
     readonly check?: (options: Options) => Resolved;
     readonly decorate: (options: Lazy<Resolved>, statics: Statics) => readonly ModuleDecorator[];
   }

   export function createDecorator<Options, Statics, Resolved = Options>(
     definition: DecoratorDefinition<Options, Statics, Resolved> & {
       readonly input: "statics-first";
     },
   ): (statics: Statics, options?: Input<Options>) => ModuleDecorator;
   export function createDecorator<Options, Statics = undefined, Resolved = Options>(
     definition: DecoratorDefinition<Options, Statics, Resolved> & {
       readonly input: "options-first";
     },
   ): (options?: Input<Options>, statics?: Statics) => ModuleDecorator;
   ```

   - Read the arguments in the declared order. Missing options use
     `defaults`; without defaults throw
     ``TypeError(`${definition.name} requires options`)``.
   - Without `check`, `resolved = lazy(options)`. With `check`: if
     `lazy(options).known` exists, call `check` now (its error propagates
     unchanged) and use `lazy(result)`; otherwise
     `resolved = lazy(function* () { return check(yield* lazy(options)); })`.
   - Return `applyDecorators(...definition.decorate(resolved, statics))`.
   - Export `createDecorator` and `DecoratorDefinition` from
     `@efkit/core/extension`. 00.3 replaces the local `Input<T>` with
     `LazyOptions<T>`.

**Tests.**

1. `packages/core/test/lazy.test.ts`: `known` for a value, a function value
   and an Effect value; `known` undefined for a generator; `lazy(lazy(x))` is
   the same handle.
2. `packages/app/test/create-decorator.test.ts` with two decorators defined
   in the test, both registering providers:
   `UseNamed` (statics-first, statics `{ token }`) registers
   `UseLayer({ token, *use() { return yield* options; } })` with a `check`
   that throws `TypeError("n required")`; `UseDefaulted` (options-first,
   `defaults: { n: 1 }`) does the same for a fixed token.
   - a value and a generator reading `Settings` both resolve;
   - a bad value throws the original `TypeError` at decoration; a generator
     returning a bad value fails bootstrap with that `TypeError`;
   - `UseDefaulted()` resolves `{ n: 1 }`; omitted options on a decorator
     without defaults throw `UseNamed requires options`;
   - a factory reading `yield* lazy(function* () { return yield* serviceKey(Settings); })`
     resolves through the nested handle.

**Command.** `pnpm vitest run packages/core/test packages/app/test`, then `pnpm check`.

**Docs.** The section documenting `@efkit/core/extension` (find it with
`grep -rn "applyDecorators" README.md packages/core/README.md`):
`createDecorator`, `lazy` and `yield* options`, with the `UseRetry` example
from [The contract](#the-contract).

**Status line.** `**Status.** Done: 00.1, 00.2. Next: 00.3. Plan: [00](./plans/00-effect-inputs.md).`

**Adoption.** Verify only.

**Commit.** `feat(core): add createDecorator and lazy options handles`

## Migration recipe

Step 1 is used by 00.1; steps 2–6 by 00.3. After each package, run its
tests (`pnpm vitest run packages/<name>`) before moving on; the core change
alone does not compile until every package is migrated, so start with core,
then go package by package in the inventory order.

1. **Providers.**
   - `useValue: v` becomes `use: v`. If `v` may be a class or a generator
     function, write `*use() { return v; }` instead.
   - `useClass: C` becomes `use: C`.
   - `useFactory: (a: A, b: B) => f(a, b), inject: [A, B]` becomes
     `*use() { return f(yield* serviceKey(A), yield* serviceKey(B)); }`.
   - `useEffect: (a: A) => eff(a), inject: [A]` becomes
     `*use() { return yield* eff(yield* serviceKey(A)); }`.
   - A factory that returned a Promise becomes `async *use() { … await … }`.
   - An optional injected token (`inject: injected ? [t] : []`) becomes
     `*use() { const value = injected ? yield* serviceKey(t) : fixed; … }`.
   - A runtime list of tokens (`inject: [Runner, ...tokens]`) becomes a loop:
     `for (const token of tokens) instances.push(yield* serviceKey(token));`.
2. **Static `configure`.** Replace `static configure(factory, ...[inject])`
   with
   `static configure(options: LazyOptions<Options>): ConfiguredModule<typeof X, Options> { return { module: X, options }; }`.
   Internal `X.configure(() => value)` calls become `X.configure(value)`.
3. **Decorators.** Rebuild module shorthands and option-taking decorators
   with `createDecorator<Options, Statics>`, per the
   [inventory](#decorator-inventory). Validation of statics goes in
   `decorate`; validation of options goes in `check`.
   `lazyModule(M, options, map)` becomes
   `M.configure(function* () { return map(yield* options); })`.
4. **Adapter makers** ([rule 7](#rules-every-task-follows)): keep static
   options and their eager validation.
5. **Tests.** Convert `{ inject, useFactory }` to generators. Keep every
   assertion; only the input form changes.
6. **Package README.** Replace the old forms in examples.

## 00.3 `LazyOptions` everywhere

**Goal.** `LazyOptions<T>` (a value or a generator) is the only options
shape. `Module.configure(options)` and every capability decorator take it;
decorators with static parts are built with `createDecorator`. Every caller
in the repository is migrated, and `{ inject, useFactory }`,
`configure(factory, inject)`, `lazyModule` and `LazyOptionsFactory` are
deleted.

**Benchmark gate.** `bench:di`, `bench:bus`, then `pnpm benchmark:verify`.

**Steps.** Core first, then every package in the
[inventory](#decorator-inventory) order with the
[migration recipe](#migration-recipe), then apps, templates, compiler
fixtures, tests and docs (rule 9).

### Core

1. **Types.** In
   [types/lazy-options.ts](../../packages/core/src/types/lazy-options.ts),
   replace today's `LazyOptions` and delete `LazyOptionsFactory`:

   ```ts
   export type LazyOptions<T> = T | LazyGenerator<T> | Lazy<T>;
   ```

   Replace the local `Input<T>` in `createDecorator` with `LazyOptions<T>`,
   and type `lazy`'s parameter as `LazyOptions<T>`.

2. **Configured modules.** Replace `ConfiguredModule` with

   ```ts
   export interface ConfiguredModule<M extends ModuleClass = ModuleClass, Options = unknown> {
     readonly module: M;
     readonly options: LazyOptions<Options>;
   }
   ```

   Delete `ModuleFactoryArguments` and `ModuleFactoryInject`. In
   `UseModule`, a configured module is valid when
   `typeof input.module === "function"` and `"options" in input`; store
   `Object.freeze({ [CONFIGURED_MODULE]: true, module, options: input.options })`
   without copying `options`, and otherwise throw
   `TypeError("Configured module requires a class and options")`. Fix every
   `.factory`/`.inject` read that `pnpm typecheck` reports.

3. **Static option resolution** (`resolveModuleOptions`, used by `compose`
   and `inspectModuleGraph`): for a configured module, a known value
   resolves to that value. A generator is stepped synchronously: if it
   returns without yielding, use its result; on the first yield (a
   dependency, a `Lazy` without `known`, an Effect or a Promise), call
   `iterator.return()` and defer the use exactly as `deferInjected` defers an
   injected factory today. An async generator is deferred. When
   `deferInjected` is false, throw what today's code throws for an injected
   factory there. Delete the `factory`/`inject` handling.
4. **Bootstrap option resolution.** In `prepareEffect`, delete the
   `options.inject` demands and replace the
   `Effect.try(() => resolveModuleOptions(...))` call with a new
   `composition/resolve-module-options-effect.ts`
   (`resolveModuleOptionsEffect`):
   - walk `graph.uses` in the same order as `resolveModuleOptions`;
   - each configured module runs
     `runFactory(run, { resolve: (token) => acquisition.ensure(token, owner), managed: acquisition.managed, subject: module.name })`
     (a known value skips it), under
     `Effect.updateContext((context) => session.projectContext(new Set([owner]), context))`;
   - apply the same snapshot and validation `resolveModuleOptions` applies
     to factory results, importing its helpers;
   - map failures with `Effect.mapError` to the existing
     `` `${owner} failed resolving configuration factory for ${module}` ``
     error with `cause` set to the original failure (copy its construction).
5. **`ProviderModule`.** `ProviderModule.configure` in
   [provider.module.ts](../../packages/core/src/provider.module.ts) takes
   `LazyOptions<…>` (its real options type) and returns
   `{ module: ProviderModule, options }`. Update every caller (rule 9),
   including [application-runtime.ts](../../packages/app/src/services/application-runtime.ts)
   and the README's `ProviderModule.configure(() => ({ provide: [...] }))`,
   which becomes `ProviderModule.configure({ provide: [...] })`.
6. **Logger installs.** `LoggerInstall` becomes
   `export interface LoggerInstall { readonly layer: LazyGenerator<Layer.Layer<never, unknown, unknown>>; }`.
   - `validateNativeInjections` and
     [validate-application-dependencies.ts](../../packages/core/src/providers/validate-application-dependencies.ts)
     drop their install checks: install dependencies are discovered and
     checked by the resolver.
   - In `finish`, replace the `needed`/`required` pre-acquisition and the
     `Reflect.apply(declaration.useFactory, …)` call with
     `yield* runFactory(declaration.layer, { resolve: (token) => ensure(token, declaration.owner), managed, subject: "logger install" })`,
     under the owner context the loop already builds (`environment`). Keep
     the `Layer.isLayer` check, its message, and installing before ordinary
     providers.
7. Delete `lazyModule` and its file.

Internal providers were migrated in 00.1; only option shapes and decorator
signatures change below.

### events, http, cli, health

1. `events`: `EventModule.configure`; `UseEvents` (options-first,
   `defaults: {}`).
2. `http`: `HttpModule.configure`; `UseHttp` (statics-first, statics
   `UseHttpRoutes`, options `HttpServerOptions`, `defaults: {}`), with the
   old `UseHttpOptions` type becoming an alias of `UseHttpRoutes`;
   `configure(() => …)` calls in
   [request.module.ts](../../packages/http/src/events/request.module.ts).
3. `cli`: `CliModule.configure`, `UseCli` (options-first), and the
   `configure(() => …)` call in
   [invocation.module.ts](../../packages/cli/src/events/invocation.module.ts).
4. `health`: `HealthModule.configure`; `UseHealth` (options-first, options
   `Pick<HealthModuleOptions, "probes">` with `defaults: {}`, statics
   `UseHealthRoutes | undefined`, route validation in `decorate`);
   `UseHealthService`.
5. Rule 9 for `EventModule.configure(`, `HttpModule.configure(`,
   `CliModule.configure(`, `HealthModule.configure(`, `UseEvents(`,
   `UseHttp(`, `UseCli(`, `UseHealth(` and `UseHealthService(`.
   `EventModule.configure` is also used by http, cli, client, rpc,
   messaging and tasks.

### logging, cache, policies, ORM, clients

1. `logger`: `UseLogger` becomes options-first and still accepts a `Logger`,
   a `Layer` or an Effect directly (check those first; an Effect is a value).
   [logger.module.ts](../../packages/logger/src/logger.module.ts) stages
   `{ *layer() { … } }`, reading the adapter and `LoggingService` with
   `yield* serviceKey(...)` and option factories with `yield* lazy(option)`.
2. `logger-pino`, `logger-consola`: options `LazyOptions<…>`; provider
   `*use() { return makePinoLogger((yield* lazy(options)).logger); }`.
3. `cache`: `CacheRegistration` drops `inject`/`useFactory` and gains
   `readonly options: LazyOptions<Omit<CacheConfiguration<…>, "namespace">>`
   (adjust `CheckedRegistration`). `UseCacheOptions` becomes the statics
   `{ adapter, policies }`; `UseCache` is statics-first with options
   `CacheDefaults`, `defaults: {}` and `check: cacheDefaults`. Each policy
   provider reads `yield* serviceKey(adapter)`, `yield* serviceKey(defaultsToken)`
   and `yield* lazy(registration.options)`, keeping today's validation and
   `CacheError({ operation: "config" })` mapping.
4. `rate-limit`: `UseRateLimit` statics-first (statics `policy`, options
   `RateLimitQuota<C>`, `check: validateQuota`).
5. `retry`: `UseRetryOptions` becomes `{ readonly name: string | symbol }`;
   `UseRetry` statics-first with options `RetryOptions`,
   `check: validateOptions`.
6. `mikro-orm`: `UseMikroOrm` options-first with statics `undefined` (item
   05 adds `{ name }`). The `MikroOrmDatabase` provider becomes
   `*use() { return yield* Effect.acquireRelease(initialize(yield* options), close); }`
   with today's `initialize`/`close` logic.
7. **Clients:**
   `ClientDefinition` in
   [client/src/types/client.ts](../../packages/client/src/types/client.ts)
   drops `inject` and changes `acquire` to `LazyOptions<T>` (a generator that
   may use `Effect.acquireRelease`). `UseClient` builds its provider as
   `*use() { const acquired = yield* lazy(client.acquire); … }`, reading
   `EventBus` with `yield* serviceKey(EventBus)` when there is middleware.
   `fetchClient`, `fetchApi`, `grpcClient` and `kafkaClient` produce
   generator `acquire`s.

### rpc, graphql, messaging, tasks

1. `rpc`: `serverProvider`
   ([server-provider.ts](../../packages/rpc/src/services/server-provider.ts))
   takes `options: LazyOptions<Options>`. With `lazy(options).known`, keep
   today's eager validation (token `connection` or inline server). The
   provider is
   `*use() { const { connection, ...rest } = yield* lazy(options); const server = isToken(connection) ? yield* serviceKey(connection) : connection; … }`.
   Keep both error messages verbatim.
2. `rpc-grpc`: `grpcServer(options: LazyOptions<GrpcServerOptions>, token?)`;
   `UseGrpc` statics-first (statics `{ handlers, errorHandlers?, middleware? }`,
   options `GrpcServerOptions`).
3. `rpc-trpc`: `trpcServer` keeps static options; `UseTrpc` statics-first
   with options `TrpcServerOptions` and `defaults: {}`.
4. `graphql-apollo`, `graphql-yoga`, `messaging-ws`, `messaging-socketio`,
   `messaging-kafka`, `inProcessTasks`, `tasks-bullmq`, `tasks-agenda`:
   static options unchanged.
5. Static decorators (`UseRpc`, `UseMessaging`, `UseTasks`, `UseGraphql`,
   `UseSchemaCli`, `UseWS`) and their modules' `configure`: only
   `configure(() => value)` becomes `configure(value)`.

### Everything else

1. Apps (`apps/*/src`), templates (`apps/efkit/templates`), generated-project
   expectations (`apps/efkit/test`), compiler fixtures and every test: use
   the new signatures.
2. `grep -rnE "useFactory|inject:|\.inject\b|lazyModule|LazyOptionsFactory|ModuleFactoryInject|configure\(\(\) =>" packages apps README.md --include=*.ts --include=*.tsx --include=*.md --include=*.hbs`
   prints only the rejection guard and its test in validate-provider,
   `node_modules` and `dist`. In
   [ROADMAP.md](../ROADMAP.md) item 05, replace "Factory providers list the
   key in `inject`, and `app.get` accepts it." with "Factories read the key
   with `yield*`, and `app.get` accepts it." (other ROADMAP mentions of the
   old names are prohibitions and stay).

**Tests.**

1. `packages/app/test/module-options.test.ts`: `M.configure(function* () { … })`
   reading `Settings`, an async generator, a failure keeping its original
   error as `cause`, two configured modules in graph order, and a
   configuration factory reading a provider declared in an init hook failing
   with the existing pre-init message. `inspectModuleGraph(root, metadata, [], { deferInjected: true })`
   resolves a value and a generator that yields nothing, and defers one that
   reads a service.

2. Every existing test passes with converted inputs. Add one case whose lazy
   argument is a generator reading a provider for each of: `UseHttp` CORS
   origins, `UseEvents`, `UseCli`, `UseHealth` probes, `UseRetry`,
   `UseRateLimit`, `UseCache` defaults, a cache policy `options`,
   `UseMikroOrm`, `pinoAdapter`, a client definition, `serverProvider`
   (a generator returning a server), `UseGrpc` and `UseTrpc`.
3. A logger install whose generator reads a missing provider fails
   bootstrap with the missing-provider message.

**Command.** `pnpm check`.

**Docs.**

- README `### Module configuration`: `Module.configure(value | generator)`
  and the startup-scope rule (rule 5); every decorator example in the root
  README and the package READMEs.
- [root AGENTS.md](../../AGENTS.md) "Module authoring": replace "take options
  or `{ inject, useFactory }` (`LazyOptions`) and reach `UseModule` as a lazy
  `ConfiguredModule` through `lazyModule`" with "take `LazyOptions` (a value
  or a generator) and are built with `createDecorator`"; replace "take their
  runtime options as `{ inject, useFactory }` through `serverProvider`" with
  "take their runtime options as `LazyOptions` through `serverProvider`".

**Status line.** `**Status.** Done. Plan: [00](./plans/00-effect-inputs.md).`
Also change the mermaid node to `n00["00 Unified Effect inputs (done)"]`.

**Adoption.** Refresh. Append to the 00.1 note: "Module options resolve as
one Effect step at bootstrap; static inspection resolves values and defers
factories that read services."

**Commit.** `refactor!: replace option factories with LazyOptions`
