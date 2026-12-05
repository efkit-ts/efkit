# Plan 05: named ORM connections, TypeORM and Drizzle

**Status: plan.** Proposed work for [ROADMAP](../ROADMAP.md) item 05.
Orchestrator: [foundation 00–07](./foundation-00-07.md). Item 03 is complete.
Start with 05.1 after [04.2](./04-event-timeout.md#042-handler-execution-budget-on-on),
then add named connections. The current MikroORM integration exposes only the
class-token connection and `UseRepository(entity, token)`.

## Every task ends the same way

Details: [per-task procedure](./foundation-00-07.md#per-task-procedure).

1. Targeted tests while iterating.
2. Benchmark gate when listed ([procedure](./foundation-00-07.md#benchmark-gate);
   record the baseline **before** editing).
3. Docs edits listed per task.
4. ROADMAP: set the item 05 status paragraph to the task's **Status line**
   ([rules](./foundation-00-07.md#updating-the-roadmap)), and apply any
   roadmap text change the task lists.
5. Adoption: `node .agents/skills/effect-api-table/scripts/refresh.mjs`. For a
   new package, re-evaluate the `unhelpful` rows. Add the task's note, then
   run `refresh.mjs --check`
   ([rules](./foundation-00-07.md#updating-the-adoption-tracker)).
6. After all edits, the [gate](./foundation-00-07.md#per-task-procedure):
   `pnpm exec oxfmt <changed files>`, `pnpm check`, `pnpm docs:check`,
   `refresh.mjs --check`. Then `git add <this task's files>` (plus `pnpm-lock.yaml` if manifests changed),
   then `git commit` with the task's message and `Roadmap 05.x.` in the body.
   `git status --short` must be empty.

## Design rule

**Effect manages each connection's lifetime. Services receive the ORM's own
object, unchanged.**

- Each ORM package acquires its connection per name with a `use`
  factory that uses `Effect.acquireRelease`, registers it under a key for that name, and
  releases it at shutdown. The value is the ORM's native object: MikroORM's
  `MikroOrmDatabase` (a thin wrapper that already exists), TypeORM's
  `DataSource`, or the Drizzle database.
- The three packages share **no interface and no package**. An ORM's users
  keep that ORM's query, transaction and repository APIs. This matches the
  workspace: there are `http-*` and `rpc-*` adapter families, but on purpose
  no `db-*` family.
- Keep MikroORM's existing repository registration and context-based
  units of work. TypeORM and Drizzle transactions use the ORM's own API
  (`dataSource.transaction(manager => …)`, `db.transaction(tx => …)`), and
  callers pass the transaction object explicitly.

### Prior art checked

Researched 2026-12-04 from the published sources, not guessed.

| Integration                                     | What it provides                                                                                                                                                                                                                                                                                                                                                                                                                                        | This plan                                                                                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@nestjs/typeorm` (`nestjs/typeorm`, `lib/`)    | `forRoot`/`forRootAsync` per `name` creates and initializes a `DataSource` (with `retryAttempts`/`retryDelay`, optional `manualInitialization`) and destroys it on shutdown. Tokens: `@InjectDataSource(name)`, `@InjectEntityManager(name)` (just `dataSource.manager`). Optional `forFeature([Entity], name)` adds unscoped `dataSource.getRepository(entity)` tokens and feeds `autoLoadEntities`. No transaction propagation, no per-request scope. | Take: one `DataSource` per name, initialize, destroy, inject as-is. Skip: repository tokens (unscoped convenience), `autoLoadEntities`, retry (not in the roadmap). |
| `@knaadh/nestjs-drizzle-postgres` (and similar) | `register({ tag, … })` creates one Drizzle instance per tag; `@Inject(tag)` injects it as-is.                                                                                                                                                                                                                                                                                                                                                           | Same: one Drizzle database per name, injected as-is, plus the host's `close` at shutdown.                                                                           |
| `@mikro-orm/nestjs`                             | `forRoot` per `contextName`, `forFeature([Entity], contextName)` with `@InjectRepository`, request-scoped `RequestContext` forking (middleware or `@CreateRequestContext`).                                                                                                                                                                                                                                                                             | Already the model of `@efkit/mikro-orm`; 05.2 adds names and `repository()` keys.                                                                                   |

## Background

- [@efkit/mikro-orm](../../packages/mikro-orm/README.md) exports
  `UseMikroOrm(options)` (an options-first `createDecorator` accepting
  `LazyOptions`), `UseRepository(entity, token)` and `MikroOrmDatabase` (`fork`,
  `transaction`, close draining through a private `#run`). The default
  registration provides the `MikroOrmDatabase`, `MikroORM` and `EntityManager`
  class tokens. Its test
  [mikro-orm.test.ts](../../packages/mikro-orm/test/mikro-orm.test.ts) uses
  `@mikro-orm/sqlite` and `defineEntity`.
- MikroORM scopes managers with its own `RequestContext` and
  `TransactionContext`. The `contextName` option separates several ORM
  instances, and `orm.discoverEntity(entity)` adds an entity after init.
- Core rejects a duplicate provider token application-wide
  ([plan-providers.ts](../../packages/core/src/providers/plan-providers.ts)):
  `Duplicate provider: <name>`. A missing dependency fails with
  `Missing provider: <name>`. One key per connection name gives "reject
  duplicate or unknown names" through these messages.
- Handler dispatch does not carry the owner module's Effect context today.
  Hooks do (`projectContext` in
  [application-runtime.ts](../../packages/app/src/services/application-runtime.ts)).
  Core also projects the provider owner's context for scoped acquisition.
  The tracker's decision notes reject projecting it for class services
  because of its cost. 05.1 adds a narrow projection for Effect keys, which
  is how services read connection keys inside handlers.
- Test drivers without native builds: `sql.js` (TypeORM `type: "sqljs"`) and
  `@electric-sql/pglite` (`drizzle-orm/pglite`). TypeORM 1.1.4 depends on
  `reflect-metadata`; Drizzle is 0.45.4.
- Vitest does not run the compiler's `serviceKey` rewrite. In test fixtures,
  write `yield* serviceKey(Token, this)` and declare the class's facts with
  `Object.defineProperty(Class, Symbol.for("efkit:service-dependencies"), { value: Object.freeze({ dependencies: () => [Token] }) })`,
  as [mikro-orm.test.ts](../../packages/mikro-orm/test/mikro-orm.test.ts)
  does. Effect-key reads (`yield* repository(Person)`, `yield* dataSource("people")`)
  need no facts.

### Connection keys (each package has its own)

Each ORM package keeps a private copy of this ~15-line helper in
`src/runtime/connection-key.ts`. It is not exported and not shared across
packages.

```ts
const keys = new Map<string, Context.Key<never, unknown>>();
const pattern = /^[A-Za-z][A-Za-z0-9_-]*$/;

export function connectionKey<T>(orm: string, name: string): Context.Key<never, T> {
  if (!pattern.test(name)) {
    throw new TypeError(`Invalid ${orm} connection name: ${name}`);
  }
  const id = `efkit/${orm}/connection/${name}`;
  let key = keys.get(id);
  if (!key) {
    key = Context.Service<never, unknown>(id);
    keys.set(id, key);
  }
  return key as Context.Key<never, T>;
}
```

A `use` generator that reads a connection key with `yield*` gets it acquired
on demand (README, `## Layer declarations`). A helper such as `repository(Person, "people")`
called inside a factory reads the factory's context instead, so read the key
directly first (`yield* dataSource("people")`) when the connection may not be
acquired yet. Class methods are unaffected: they run at
dispatch, after every singleton is acquired. A typed symbol read through
`serviceKey(Token)` is also compiler-bound in class methods; this differs
from directly yielding an ORM `Context.Key`, which requires the runtime
context described in 05.1.

The default name is `"default"` in every package. Check that core's
`tokenName` prints the key id, so duplicate and missing errors read
`Duplicate provider: efkit/<orm>/connection/<name>`. If it prints something
else, assert what it prints in the tests.

**Running service methods in tests.** A connection key is a native Effect
key, provided only by the application's context. Run a service method that
reads one with `app.provide(invoke(() => service.method()))`, never a bare
`Effect.runPromise(invoke(...))`, and keep that context when nesting Promise
or Effect runners.

### Adding a package (05.3, 05.4)

Use `packages/mikro-orm` as the template.

1. `packages/<name>/package.json` (copy the shape: `type: module`, `exports`,
   `files`, `scripts.build:types`), `tsconfig.build.json` (copy unchanged),
   `README.md`, `src/index.ts`, `test/<name>.test.ts`.
2. Root [tsconfig.json](../../tsconfig.json) `compilerOptions.paths`:
   `"@efkit/<name>": ["./packages/<name>/src/index.ts"]`, placed next to
   `@efkit/mikro-orm`.
3. [vitest.config.ts](../../vitest.config.ts): an alias entry like the
   `@efkit/mikro-orm` one.
4. [tsdown.config.ts](../../tsdown.config.ts):
   `{ entry: { index: "packages/<name>/src/index.ts" }, outDir: "packages/<name>/dist" },`.
5. Peers use caret or `workspace:^` ranges, repeated as exact
   `devDependencies` pins ([packages/AGENTS.md](../../packages/AGENTS.md)).
6. `pnpm install`, then `pnpm build` to prove the package builds.
7. Docs: [README.md](../../README.md) packages table row,
   [PACKAGES.md](../PACKAGES.md) section (copy the `@efkit/mikro-orm` section
   shape), and the capability band in
   [ARCHITECTURE.md](../ARCHITECTURE.md).

## 05.1 Owner Effect context in dispatch

**Goal.** A handler can `yield*` an Effect-key provider (such as a
`repository()` key) or a native Layer service that its owner module can see.
Owners that see none keep the existing dispatch path.

**Benchmark gate.** `bench:bus`, then `pnpm benchmark:verify`. The benchmark
owners have no keyed providers, so any regression above 3% fails the task.

**Steps.**

1. Contract `packages/core/src/contracts/abstracts/module-effect-context.ts`:

   ```ts
   import type { Context } from "effect";
   import type { ModuleClass } from "../../types/core.js";

   export abstract class ModuleEffectContext {
     /**
      * The context a handler owned by `owner` should run with, given the
      * caller's `incoming` context: managed keys the owner cannot read are
      * removed, the owner's readable Effect-key services are added, and
      * incoming values for keys the owner can read win (so a caller's
      * `Effect.provideService` overrides survive nested dispatch). Undefined when
      * `incoming` already needs no change.
      */
     abstract project(
       owner: ModuleClass,
       incoming: Context.Context<never>,
     ): Context.Context<never> | undefined;

     /** False when `owner` sees no Effect-key provider or native Layer: dispatch skips projection. */
     abstract affects(owner: ModuleClass): boolean;
   }
   ```

   Export it wherever `OperationScope` is exported.

2. `packages/core/src/services/effect-module-effect-context.ts`: class
   `EffectModuleEffectContext extends ModuleEffectContext` with
   `attach(project: (owner: ModuleClass, incoming: Context.Context<never>) => Context.Context<never> | undefined, affects: (owner: ModuleClass) => boolean)`.
   A second `attach` throws `"Module Effect context is already initialized"`.
   `project(...)` and `affects(...)` delegate, and throw
   `"Module Effect context is not initialized"` before attach. Follow
   [effect-di-container.ts](../../packages/core/src/services/effect-di-container.ts).
3. Default provider in `#defaults` of
   [default-module-composer.ts](../../packages/core/src/services/default-module-composer.ts):
   `{ token: ModuleEffectContext, *use() { return new EffectModuleEffectContext(); } },`.
   Use a factory, not a value, so each application gets its own instance.
4. [effect-runtime-session.ts](../../packages/core/src/services/effect-runtime-session.ts):
   - `RuntimeViews`: add
     `projections: Map<ModuleClass, OwnerProjection | undefined>`, create it in
     `runtimeViews()`, and clear it in `invalidate()`. Declare
     `interface OwnerProjection { readonly hidden: ReadonlySet<string>; readonly added: Context.Context<never> | undefined }`
     in the same file.
   - Add `function projectionFor(state: RuntimeState, owner: ModuleClass): OwnerProjection | undefined`.
     It touches **only capability keys**: Effect-key providers
     (`state.keyed`, skipping read-only tokens with
     `isReadonlyToken(token, state.readonlyTokens)`) and native Layer
     services. Built-in keys (`ConfigService.key`, `ApplicationConfig`,
     `LoggingService.key`, `References.CurrentLoggers`, the module context)
     and every key that is not managed pass through unchanged, exactly as the
     caller provided them. That keeps nested dispatch's settings and logging
     behavior identical to today.
     1. Return the cached entry when `state.views.projections.has(owner)`.
     2. For each `[token, binding]` of `state.keyed` that is not read-only and
        whose `binding.value` is not a `ScopedProvider`: when
        `canAccessProvider(owner, binding.owners, state.graph, binding.receivers)`
        put `[token.key, binding.value]` in an `added` map, otherwise put
        `token.key` in `hidden`.
     3. Native Layer services: let
        `visible = layerContext(nativeBindings(state.bindings, state.layerTokens), state.graph, new Set([owner]))`
        and `all = layerContext(nativeBindings(state.bindings, state.layerTokens), state.graph, undefined)`.
        Read `layerContext` first and confirm that `undefined` owners means
        "every service"; if not, collect `all` from the native bindings
        directly. Copy `visible.mapUnsafe` entries into `added`; put every key
        of `all.mapUnsafe` that `visible` lacks into `hidden`.
     4. The result is `undefined` when `hidden` and `added` are both empty,
        otherwise
        `{ hidden, added: added.size ? Context.makeUnsafe<never>(added) : undefined }`.
        Cache it only when `state.phase === "open"`, and return it.
   - Add `function projectForOwner(state: RuntimeState, owner: ModuleClass, incoming: Context.Context<never>)`:

     ```ts
     const projection = projectionFor(state, owner);
     if (projection === undefined) {
       return undefined; // the owner sees no capability keys: existing path
     }
     let kept: Map<string, unknown> | undefined;
     for (const key of projection.hidden) {
       if (incoming.mapUnsafe.has(key)) {
         kept ??= new Map(incoming.mapUnsafe); // copy only when something must go
         kept.delete(key);
       }
     }
     const adds =
       projection.added !== undefined &&
       [...projection.added.mapUnsafe.keys()].some((key) => !incoming.mapUnsafe.has(key));
     if (kept === undefined && !adds) {
       return undefined; // nothing to remove, every readable key already present
     }
     const base = kept ? Context.makeUnsafe<never>(kept) : incoming;
     // Owner services first, incoming second: incoming values for readable keys win.
     return adds ? Context.merge(projection.added!, base) : base;
     ```

     It never copies when nothing is hidden in `incoming`, and returns
     `undefined` when the owner only hides keys the caller does not have. Applications without Effect-key providers or native Layers get
     `undefined` for every owner, so dispatch keeps today's path.

   - In `attach(context)` inside `createRuntimeSession`, after
     `attachContainers(state, scopes)`, look up the instance the same way
     `attachContainers` finds the container and call
     `instance.attach((owner, incoming) => projectForOwner(state, owner, incoming), (owner) => projectionFor(state, owner) !== undefined)`.

5. Events wiring. Add an 8th `EventBus` constructor parameter
   `private readonly contexts?: ModuleEffectContext`, plus `contexts` in
   `PreparedBusOptions` (`BusParameters[7]`) and `EventBusPlan`. In
   [configure-events.ts](../../packages/events/src/events/configure-events.ts),
   read `const contexts = yield* serviceKey(ModuleEffectContext);` after
   `operations` in the existing EventBus provider's `*use()` generator
   and pass `contexts` to `buildEventBus`.
6. Add `readonly owner?: ModuleClass | undefined;` to `DispatchRoute` and pass
   `owner: route.owner` everywhere `timeout` is passed (plan 04, 04.2 step 6:
   the constructor, `#childFactory`, `#prepareEnveloped`, `prepareEvent`). If
   04.2 is not done yet, add the field in those same four places. Also give
   the **error-handler routes** built in the constructor (the
   `for (const [owner, routes] of errors?.routes ?? [])` loop) `owner` from
   that loop. Error handlers run after the failed handler's context has
   unwound and need their own module's context.
7. In `#runRoute` and `#dispatchChildRoute`, project **at execution time,
   inside** the existing operation wrapper and the deadline wrapper from 04, so the
   `CurrentOperation` and `CurrentDeadline` they install are part of the
   context being projected. Wrap only the innermost `route.execute(...)`
   effect, before those wrappers are applied around it:

   ```ts
   const contexts = this.contexts;
   const owner = route.owner;
   if (contexts !== undefined && owner !== undefined && contexts.affects(owner)) {
     const inner = execution;
     execution = Effect.withFiber((current) => {
       const projected = contexts.project(owner, current.context);
       return projected === undefined ? inner : Effect.provideContext(inner, projected);
     });
   }
   ```

   `affects` is false for owners that see no capability keys (every
   benchmark route), so ordinary dispatch keeps today's path. `projected`
   is the complete context: it keeps the incoming entries the owner may
   read, including `Scope`, references, `CurrentOperation` and
   `CurrentDeadline`.

**Tests.**

1. New `packages/events/test/owner-context.test.ts`. Define a key the way
   `node_modules/effect/AGENTS.md` shows for `Context.Service`, for example
   `class Greeting extends Context.Service<Greeting, { readonly text: string }>()("test/Greeting") {}`.
   - Module `Greetings` declares `@UseLayer({ token: Greeting, use: { text: "hi" } })`
     and a handler `*handle() { return (yield* Greeting).text; }`. Dispatching
     returns `"hi"`.
   - A sibling module's handler that cannot see `Greeting` fails with a
     missing-service error.
   - A handler that dispatches into another module's handler: the child sees
     its own module's keys. Handlers reach the bus through a test-scoped
     `let bus: EventBus` assigned right after bootstrap, never by injecting
     `EventBus` into a handler the bus builds (a rejected cycle).
   - No leak: module A's handler (A owns private key `Secret`) dispatches into
     module B's handler, and B cannot see `Secret`. B's `yield* Secret` fails
     with a missing-service error. Run it once with B owning no keys at all
     and once with B owning its own key.
   - Built-ins pass through: in an app that has an Effect-key provider (so
     projection is active), a handler in module B, reached by a nested
     dispatch from module A, reads `ConfigService` settings and logs through
     a configured `UseLogger` logger. Both behave exactly as in a direct
     dispatch to B (same settings value, the log line reaches the test
     logger).
   - Wrappers survive: with a `lifetime: "request"` provider, plan 04's timeout and
     an Effect-key provider in the same owner, one dispatch reads the request
     value (no "needs an active operation" error), reads the key, and times
     out at the configured budget.
   - Overrides survive: a handler in A runs
     `Effect.provideService(child, Greeting, { text: "override" })` around a
     dispatch into another A handler that reads `Greeting`. The child sees
     `"override"`.
   - A nested dispatch inside the same module, whose incoming context already
     holds every readable key, gets `undefined` from `project` (no copy).
   - `app.get(ModuleEffectContext).project(ModuleWithoutKeys, Context.empty())`
     is `undefined`.
   - An `errorHandlers` handler of module A reads A's `Greeting` after a
     failing A handler.
   - A Layer service from `@UseLayer(Layer.succeed(...))` in the module is
     readable in its handler.
2. [http.test.ts](../../packages/http/test/http.test.ts): add one case with
   the file's existing route harness. A `@Get` handler that `yield*`s an
   Effect-key provider of its module answers 200 with the value.

**Command.** `pnpm vitest run packages/events packages/http packages/core/test packages/app/test`.

**Docs.**

- README section `### Native Effect Layers` (or `### Class services with serviceKey`):
  a handler can `yield*` Effect-key providers and native Layer services its
  module can see.
- ROADMAP item 05: replace "It works in lifecycle hooks and under
  `app.provide`, but not inside `EventBus.dispatch` or `dispatchEffect`. Run
  handler dispatch in the owner module's context and rerun the dispatch
  benchmark gate." with "It works in lifecycle hooks, under `app.provide`, and
  inside handler dispatch for keys the handler's module can see."

**Status line.** `**Status.** Done: 05.1. Next: 05.2. Plan: [05](./plans/05-named-orm-connections.md).`

**Adoption.** Refresh. Rewrite the **Rejected** note "Per-dispatch context
projection for class services" to:

> **Per-dispatch context projection for class services:** the
> `Effect.updateContext` dry run on Effect 4.2.0 raised registered event
> dispatch from 2736 to about 3550 ns/op (about 30%) in a synthetic benchmark.
> Class services stay bound at construction. Dispatch projects only Effect-key
> services: `ModuleEffectContext.project` drops managed keys the owner cannot
> read and adds the owner's readable Effect-key providers and native Layer
> services. It copies the context only when something changes, so routes whose
> owner reads none and whose caller carries none keep the existing path.

**Commit.** `feat(events): read owner Effect-key providers inside handler dispatch`

## 05.2 Named MikroORM connections and shorthands

**API after this task.**

```ts
@Module()
@UseMikroOrm(peopleOptions, { name: "people" }) // name defaults to "default"
@UseMikroOrm(auditOptions, { name: "audit" })
@UseLayer(People)
class PeopleModule {}

class People {
  *add(name: string) {
    const database = yield* MikroOrmDatabase.key("people"); // fork / transaction as today
    // Shorthand for `(yield* MikroOrmDatabase.key("people")).orm.em`.
    const manager = yield* entityManager("people");
    // Shorthand for `manager.getRepository(Person)`; registers nothing.
    const persons = yield* repository(Person, "people");
    return yield* database.transaction(async () => {
      const person = persons.create({ name });
      await manager.flush(); // resolves to the transaction's fork, as today
      return person.id;
    });
  }

  *count() {
    // Second argument omitted: the default connection's manager, the same
    // object as `serviceKey(EntityManager)`.
    const persons = yield* repository(Person);
    const database = yield* MikroOrmDatabase.key();
    return yield* database.fork(() => persons.count());
  }
}
```

`UseMikroOrm(options)` and `UseRepository(entity, token)` keep working
unchanged. The default connection still registers the `MikroOrmDatabase`,
`MikroORM` and `EntityManager` class tokens, so `yield* serviceKey(EntityManager)`
keeps working for `"default"`.

The two new functions are shorthands. They register nothing:

- `entityManager(name?)` is `(yield* MikroOrmDatabase.key(name)).orm.em`.
  `entityManager()` returns the same object as `serviceKey(EntityManager)`.
- `repository(entity, connection?)` is
  `(yield* manager).getRepository(entity)`. The second argument is either a
  connection name (`"people"` becomes `entityManager("people")` inside) or any
  manager you can `yield*`, such as `serviceKey(SomeToken)` for an application
  token like a request-scoped fork (test 10). Omitted, it is the default
  connection.

`orm.em` is MikroORM's context-aware manager, **not** an automatic
per-request fork. It and its repositories resolve to the current fork only
inside `database.fork(...)` or `database.transaction(...)` callbacks, and
throw MikroORM's `ValidationError` outside them, as today. Entities must be
known to the ORM through its own `entities` option; no Efkit registration adds
them. Forking, transactions and repositories stay MikroORM's own behavior.
This task only adds names and the two shorthands.

**Steps.**

1. [package.json](../../packages/mikro-orm/package.json): add
   `@efkit/events: "workspace:*"` to `devDependencies` for the dispatch test.
   `pnpm install`.
2. Add `src/runtime/connection-key.ts`
   ([Connection keys](#connection-keys-each-package-has-its-own)) and
   `src/contracts/consts/default-connection.ts`
   (`export const defaultConnection = "default";`).
3. [mikro-orm-database.ts](../../packages/mikro-orm/src/services/mikro-orm-database.ts):
   - Constructor `(readonly orm: MikroORM, readonly name: string = defaultConnection)`.
   - Add
     `static key(name: string = defaultConnection): Context.Key<never, MikroOrmDatabase> { return connectionKey("mikro-orm", name); }`.
   - Leave `fork`, `transaction`, `close` and `#run` unchanged.
4. [use-mikro-orm.ts](../../packages/mikro-orm/src/decorators/use-mikro-orm.ts):
   - Keep the existing options-first `createDecorator` and give it the statics type
     `{ readonly name?: string } | undefined`, so the call is
     `UseMikroOrm(options, { name })`. In `decorate(options, statics)`, read
     `const name = statics?.name ?? defaultConnection;` and validate it
     eagerly by calling `MikroOrmDatabase.key(name)` before building the
     decorators.
   - `initialize(options, name)`: if `options.contextName !== undefined`, throw
     `TypeError("Use the UseMikroOrm name option instead of contextName")`.
     Pass `contextName: name`, and construct `new MikroOrmDatabase(orm, name)`.
   - Register the acquired database under `MikroOrmDatabase.key(name)`
     instead of the `MikroOrmDatabase` class token: the same `*use()`
     generator with `Effect.acquireRelease`. Keep
     `const values = yield* lazy(options)` in the provider so yieldable
     options are resolved in the owning module at acquisition.
   - When `name === defaultConnection`, also register the class alias
     `{ token: MikroOrmDatabase, *use() { return yield* MikroOrmDatabase.key(); } }`
     and keep the existing `MikroORM` and `EntityManager` providers.
5. New `src/runtime/entity-manager.ts`:

   ```ts
   /**
    * Shorthand for `(yield* MikroOrmDatabase.key(name)).orm.em`: MikroORM's
    * context-aware EntityManager of the connection. It resolves to the current
    * fork inside `fork`/`transaction` callbacks; it does not fork by itself.
    */
   export function entityManager(name: string = defaultConnection): Effect.Effect<EntityManager> {
     return Effect.map(MikroOrmDatabase.key(name), (database) => database.orm.em);
   }
   ```

   The default reads the connection key, not the `EntityManager` class token.
   A plain function cannot read class services, which only Efkit-constructed
   class methods can bind. The value is the same object either way.

6. New `src/runtime/repository.ts`:

   ```ts
   /**
    * Shorthand for `(yield* manager).getRepository(entity)`. `connection` is a
    * connection name (read through `entityManager(name)`) or a manager source
    * such as `serviceKey(Token)`; omitted, the default connection. Registers
    * nothing; MikroORM caches one repository per entity per manager.
    */
   export function repository<Entity extends object>(
     entity: EntityClass<Entity> | EntitySchema<Entity>,
     connection: string | Yieldable<EntityManager> = defaultConnection,
   ): Effect.Effect<GetRepository<Entity, EntityRepository<Entity>>> {
     const manager = typeof connection === "string" ? entityManager(connection) : connection;
     return Effect.gen(function* () {
       return (yield* manager).getRepository(entity) as never;
     });
   }
   ```

   - Check that `GetRepository`, `EntityClass` and `EntitySchema` exist in
     `packages/mikro-orm/node_modules/@mikro-orm/core` (v7.2.13) and use the exported names. The
     type must make `yield* repository(User)` return `UserRepository` for an
     entity defined with `repository: () => UserRepository`, and
     `EntityRepository<Note>` for an entity without one. Add type-level
     assertions in the test.
   - `Yieldable<T>` must accept `Effect.Effect<T>` (from
     `entityManager(...)`), `Context.Key<never, T>` (the declared type of
     `serviceKey(Token)`), and `Iterable<never, T>` (the compiler-bound form
     of `serviceKey`). Look for an existing type in
     `node_modules/effect/src/Effect.ts` (for example `Effect.Yieldable`)
     before declaring one.
   - `manager` may be `serviceKey(SomeManagerToken)` written in the calling
     class method. The compiler records that token as the class's dependency
     (validated at bootstrap) and rewrites the call to the instance's binding:
     a value for a singleton manager, or a per-operation read for
     a request-scoped one. The compiler analyzes `serviceKey(Token)` calls in
     method bodies even when they are passed as arguments (see the
     `() => serviceKey(Counter)` case in
     [compiler.test.ts](../../packages/compiler/test/compiler.test.ts)); check
     this again before relying on it.
   - Never pass a bare class (`repository(Person, OperationEntityManager)`).
     The compiler would not see a dependency, and a plain function cannot
     read class services.

7. Export `entityManager` and `repository` from
   [index.ts](../../packages/mikro-orm/src/index.ts). Do not add a new
   `UseRepository` form.

**Tests.** New `packages/mikro-orm/test/named-connections.test.ts`, using the
entity style of mikro-orm.test.ts (`defineEntity`; one entity with a custom
repository class, one without).

1. Two connections, `people` and `audit`. Each is
   `{ driver: SqliteDriver, dbName: ":memory:", entities: [...] }` listing its
   own entities. Create each schema with
   `app.get(MikroOrmDatabase.key(name)).orm.schema.create()`.
2. Repository shorthand: inside a service method run with `app.provide(invoke(...))`,
   `yield* repository(Person, "people")` is
   `app.get(MikroOrmDatabase.key("people")).orm.em.getRepository(Person)`.
   Reading it twice returns the same object. With a default connection
   present, `yield* repository(Person)` is
   `app.get(EntityManager).getRepository(Person)`. Type assertions: the custom
   repository class for the entity that declares one, and
   `EntityRepository<…>` for the entity that does not.
3. Isolation: inside a people transaction that fails after writing a person,
   also write an audit entry through the audit database. The person is
   absent afterwards and the audit entry persists.
4. Join (MikroORM's own context): inside
   `app.get(MikroOrmDatabase.key("people")).transaction(async (em) => …)`, a
   nested service's repository from
   `repository(Person, "people")` sees the transaction
   (`repository.getEntityManager().getContext() === em`).
5. Dispatch: an `@On` handler in a module that can see the people connection
   reads `yield* repository(Person, "people")` during
   `bus.dispatchEffect` (05.1).
6. Errors:
   - two `UseMikroOrm(…, { name: "people" })` fail with `Duplicate provider`
     naming the people connection key;
   - with no `"nope"` connection, `yield* entityManager("nope")` and
     `yield* repository(Person, "nope")` fail with a
     missing-service error;
   - `contextName` in options fails with the step 4 `TypeError`;
   - `{ name: "1bad" }` throws `Invalid mikro-orm connection name` at
     decoration.
7. Acquisition failure: the second connection's factory throws. Bootstrap
   fails, and the first connection's `orm.close` (spied through `vi.spyOn` on
   `MikroORM.prototype.close`, or a counter) ran.
8. The existing `mikro-orm.test.ts` passes unchanged, including its
   `serviceKey(EntityManager)` reads and `UseRepository(entity, token)`
   registrations on the default connection.
9. Named managers: inside a service method run with `app.provide(invoke(...))`,
   `yield* entityManager("people")` is
   `app.get(MikroOrmDatabase.key("people")).orm.em` and differs from
   `yield* entityManager("audit")`. A service reads
   `yield* entityManager("people")` before calling
   `database.transaction(async (em) => …)`. Inside the callback,
   `manager.getContext() === em`, matching the existing default-connection
   test. `yield* entityManager()` with no name equals the `EntityManager`
   class token value. Also assert:
   - inside a people `fork`, the people manager's `getContext()` is the fork
     (not the global manager), and is the same fork after an `await`;
   - inside a people `fork` or `transaction`, the audit manager's
     `getContext()` still throws MikroORM's `ValidationError` (connections do
     not share forks);
   - outside any callback, the people manager's `getContext()` throws
     `ValidationError`;
   - two separate `fork` calls see two distinct managers.
10. One fork per operation (application recipe using the existing request
    lifetime; no package code). Register in the test module:

    ```ts
    abstract class OperationEntityManager extends EntityManager {}

    @UseLayer({
      token: OperationEntityManager,
      lifetime: "request",
      *use() {
        return (yield* serviceKey(EntityManager)).fork();
      },
      dispose: (em: EntityManager) => em.clear(),
    })
    ```

    A handler and two nested Effect-style services (generator methods; use
    `serviceKey(OperationEntityManager, this)` plus facts) each read the token
    during one `bus.dispatchEffect`. All three get the same fork, and a second
    dispatch gets a different one. A `Person` loaded by the handler is the
    same object the innermost service loads (one identity map). The fork works
    with no `database.fork` callback, and `fork.begin()` / `fork.rollback()`
    around writes from all three services rolls all of them back. Reading the
    token outside an operation fails with the
    `needs an active operation` error.

11. Repository on the operation fork: with test 10's recipe, a handler and a
    nested service each read
    `yield* repository(Person, serviceKey(OperationEntityManager, this))`.
    Declare `OperationEntityManager` in the class facts, because the test
    emulates the compiler. In one dispatch both get the same object, and it is
    `fork.getRepository(Person)` of that operation's fork. The next dispatch
    gets a different one.

**Command.** `pnpm vitest run packages/mikro-orm`.

**Docs.**

- [mikro-orm README](../../packages/mikro-orm/README.md): cover
  - connection names and `MikroOrmDatabase.key`;
  - the two shorthands, `entityManager(name?)` and
    `repository(entity, manager?)`: they register nothing, the default is the
    same object as `serviceKey(EntityManager)`, and both are context-aware
    rather than an automatic fork;
  - that entities come from the ORM's `entities` option;
  - the default class tokens.

  Update the README example to show the default `serviceKey(EntityManager)`,
  `repository(Person)`, and a named `repository(Person, "people")`.
  Show `UseRepository(entity, token)` as the existing way to inject a
  repository class with `serviceKey`.

- Also add a `## One fork per operation` section with the recipe from test 10
  (application form, `*use()`) and its rules:
  - It needs its own token, because `EntityManager` is already the singleton.
  - Every service in one operation (HTTP request, message, command) shares the
    fork, Effect-style or Promise-style, with no `database.fork` callback.
  - Transactions on it use `fork.begin()` / `commit()` / `rollback()` or
    `fork.transactional(...)`.
  - `em.fork()` defaults to `useContext: false`, so the fork does not join a
    `database.transaction(...)` opened elsewhere.
  - Parallel fibers in one operation share it, so do not flush concurrently.
  - Repositories on it come from
    `yield* repository(Person, serviceKey(OperationEntityManager))`. Never
    pass the bare class.
- [PACKAGES.md](../PACKAGES.md) `@efkit/mikro-orm`: add
  `packages/mikro-orm/src/runtime/repository.ts`,
  `packages/mikro-orm/src/runtime/entity-manager.ts` and
  `packages/mikro-orm/src/runtime/connection-key.ts`.
- ROADMAP item 05:
  - In **Concept.**, replace "Repositories choose their connection at
    registration." with "Repositories come from a connection's manager:
    `repository(Person)` uses the default connection and
    `repository(Person, manager)` another one."
  - In **Build.**, replace "`UseMikroOrm(options)` and
    `UseRepository(Person)` use it." with "`UseMikroOrm(options)` and
    `repository(Person)` use it."
  - Replace the whole paragraph that starts "`UseRepository(entity, { connection })`
    registers the entity's repository" with: "`repository(entity, manager?)`
    is a shorthand for `(yield* manager).getRepository(entity)`, and
    `entityManager(name?)` for the named connection's `EntityManager`. Neither
    registers anything. The repository's type comes from the entity's
    `repository` option, so `yield* repository(Person)` returns
    `PersonRepository`. Omitting the manager uses the default connection, the
    same object as `serviceKey(EntityManager)`. Entities come from each ORM's
    `entities` option."
  - In **Effect adoption.**, replace "Reuse `Context` (in use) for repository
    keys" with "Reuse `Context` (in use) for connection keys".
  - In the example, drop `@UseRepository(Person, { connection: "people" })`
    and use `yield* repository(Person, "people")`.

**Status line.** `**Status.** Done: 05.1, 05.2. Next: 05.3. Plan: [05](./plans/05-named-orm-connections.md).`

**Adoption.** Refresh. Add under **In use**:

> **ORM connections:** each ORM package acquires its connections per name with
> `Effect.acquireRelease` and registers them under one `Context.Service` key
> per name. `@efkit/mikro-orm` adds two Effect shorthands over those keys:
> `entityManager(name)` and `repository(entity, manager?)`. They register
> nothing and are read with `yield*` in hooks, `app.provide` and handler
> dispatch.

**Commit.** `feat(mikro-orm): add named connections and shorthands`

## 05.3 `@efkit/typeorm`

**API.** The host builds the `DataSource`; Efkit owns its lifetime and injects
it as-is.

```ts
@UseTypeOrm(
  function* () {
    return new DataSource(peopleOptions(yield* serviceKey(Settings)));
  },
  { name: "people" },
)
class DatabaseModule {}

class People {
  *rename(id: number, name: string) {
    // Shorthand for `(yield* dataSource("people")).getRepository(Person)`.
    const persons = yield* repository(Person, "people"); // omit → default DataSource
    yield* Effect.promise(() => persons.update(id, { name }));
  }

  *createWithAudit(name: string) {
    // Plain TypeORM: the DataSource the factory returned.
    const people = yield* dataSource("people");
    yield* Effect.promise(() =>
      people.transaction(async (manager) => {
        await manager.save(Person, { name });
        await audit.record(manager, "created"); // pass the manager explicitly
      }),
    );
  }
}
```

**Package.** `packages/typeorm`, name `@efkit/typeorm`. Peers: `@efkit/core`
(`workspace:^`), `effect: ^4.2.0`, `typeorm: ^1.1.4`. Dev pins:
`typeorm: 1.1.4`, `effect: 4.2.0`, `sql.js` (current version, via
`npm view sql.js version`), `reflect-metadata: 0.2.2`, `@efkit/app`,
`@efkit/core`, `@efkit/events` (`workspace:*`). Register it with
[Adding a package](#adding-a-package-053-054).

**Rules.**

- The source imports `typeorm` **type-only**
  (`import type { DataSource } from "typeorm";`). The host constructs the
  `DataSource`, so the package never loads TypeORM or `reflect-metadata`
  itself. Check with `grep -rn "from \"typeorm\"" packages/typeorm/src`; every
  hit must be `import type`.
- If importing `typeorm` in the test needs `reflect-metadata`, add
  `import "reflect-metadata";` as the first line of the test file only.
- Tests define entities with `new EntitySchema({...})`, never TypeORM
  decorators.
- No repository registration (`UseRepository`), no repository or
  `EntityManager` tokens, no transaction helper, no retry.
  `repository(entity, connection?)` is only a shorthand: it yields a source
  and calls TypeORM's own `getRepository`. The second argument is a
  connection name (`"people"` becomes `dataSource("people")` inside), a
  connection token such as `dataSource("people")`, or `serviceKey(Token)` for
  an application's own `DataSource` or `EntityManager` token. Omitted, it
  means `dataSource()`. It registers nothing and returns exactly what
  `getRepository(entity)` on that object returns. This mirrors MikroORM's
  `repository(entity, connection?)` in 05.2. Users call
  `dataSource.manager` and `dataSource.transaction` themselves (see
  [Prior art](#prior-art-checked) for what `@nestjs/typeorm` offers and why
  this plan skips the rest).

**Source.** One value export per file.

1. `src/runtime/connection-key.ts` and
   `src/contracts/consts/default-connection.ts`, as in
   [Connection keys](#connection-keys-each-package-has-its-own).
2. `src/runtime/data-source.ts`:

   ```ts
   /** The DataSource registered under `name` by UseTypeOrm. */
   export function dataSource(name: string = defaultConnection): Context.Key<never, DataSource> {
     return connectionKey("typeorm", name);
   }
   ```

3. `src/decorators/use-typeorm.ts`:

   ```ts
   type TypeOrmStatics = { readonly name?: string } | undefined;

   function acquire(source: DataSource) {
     const opened = Effect.tryPromise({
       try: async () => {
         const owned = !source.isInitialized;
         if (owned) await source.initialize();
         return { source, owned };
       },
       catch: (error) => error,
     });
     return Effect.acquireRelease(opened, ({ source, owned }) =>
       owned && source.isInitialized
         ? Effect.orDie(Effect.tryPromise({ try: () => source.destroy(), catch: (error) => error }))
         : Effect.void,
     ).pipe(Effect.map(({ source }) => source));
   }

   export const UseTypeOrm = createDecorator<DataSource, TypeOrmStatics>({
     name: "UseTypeOrm",
     input: "options-first",
     decorate: (options, statics) => [
       UseLayer({
         token: dataSource(statics?.name ?? defaultConnection), // validates the name
         *use() {
           return yield* acquire(yield* options);
         },
       }),
     ],
   });
   ```

   `createDecorator` from `@efkit/core/extension` passes a `Lazy` handle to
   `decorate`. `yield* options` resolves that handle inside the provider.
   `acquire` is private to the decorator file.

   Efkit destroys only a `DataSource` it initialized: "explicit disposal wins;
   externally owned values are not disposed" (core rule). A host that
   initialized its `DataSource` before bootstrap keeps ownership. A
   `DataSource` instance passed directly is a value, so the
   provider factory has no dependencies and receives it unchanged.

4. `src/runtime/repository.ts`:

   ```ts
   import type { EntityTarget, ObjectLiteral, Repository } from "typeorm";

   /** Anything with TypeORM's `getRepository`: a `DataSource` or an `EntityManager`. */
   interface RepositorySource {
     getRepository<Entity extends ObjectLiteral>(target: EntityTarget<Entity>): Repository<Entity>;
   }

   /**
    * Shorthand for `(yield* source).getRepository(entity)`. `connection` is a
    * connection name (read through `dataSource(name)`) or a source such as
    * `dataSource("people")` or `serviceKey(Token)` in the calling class method;
    * omitted, the default `DataSource`. Registers nothing; TypeORM caches
    * repositories per manager.
    */
   export function repository<Entity extends ObjectLiteral>(
     entity: EntityTarget<Entity>,
     connection: string | Yieldable<RepositorySource> = defaultConnection,
   ): Effect.Effect<Repository<Entity>> {
     const source = typeof connection === "string" ? dataSource(connection) : connection;
     return Effect.gen(function* () {
       return (yield* source).getRepository(entity);
     });
   }
   ```

   Use the same `Yieldable<T>` type as MikroORM's 05.2 overload: it must
   accept `Context.Key<never, T>` (what `dataSource(name)` and the declared
   type of `serviceKey(Token)` are) and `Iterable<never, T>` (the
   compiler-bound form of `serviceKey`). Each package declares or imports it
   on its own; do not share it across packages. It is an Effect, not a DI
   key, so `app.get` and `use` factories read `dataSource(name)` and
   call `getRepository` themselves. Never pass a bare class as `source`:
   wrap an application token in `serviceKey(...)` so the compiler records
   and binds the dependency.

5. `src/index.ts`: export `UseTypeOrm`, `dataSource` and `repository`.

**Tests.** `packages/typeorm/test/typeorm.test.ts`. Host factories build
`new DataSource({ type: "sqljs", entities: [PersonSchema], synchronize: true })`.

1. Two named connections: `app.get(dataSource("people"))` is the exact object
   the people factory returned, and differs from the audit one. Data written
   through one is absent from the other.
2. A factory provider
   `*use() { return yield* dataSource("people"); }`
   receives the same object.
3. An `@On` handler reads `yield* dataSource("people")` during dispatch
   (05.1) and queries through `getRepository(PersonSchema)`.
4. Ownership: an uninitialized `DataSource` is initialized at bootstrap and
   destroyed at `app.shutdown()`. A `DataSource` the host initialized before
   bootstrap is still `isInitialized` after `app.shutdown()`.
5. Acquisition failure: the second factory returns a `DataSource` whose
   `initialize` rejects (invalid options). Bootstrap fails, and the first,
   owned `DataSource` is destroyed.
6. Errors: two `UseTypeOrm(…, { name: "people" })` fail with
   `Duplicate provider` naming `efkit/typeorm/connection/people`. A factory
   `*use() { return yield* dataSource("nope"); }` fails with `Missing provider`.
   `{ name: "1bad" }` throws `Invalid typeorm connection name` at decoration.
7. Repository shorthand: inside a handler or a service method run with `app.provide(invoke(...))`,
   `yield* repository(PersonSchema, "people")` and
   `yield* repository(PersonSchema, dataSource("people"))` are the same object
   as `app.get(dataSource("people")).getRepository(PersonSchema)`.
   `yield* repository(PersonSchema)` reads the `default` connection. Writes
   through it land in the people database only. With no provider for
   `"nope"`, `yield* repository(PersonSchema, "nope")` fails with
   a missing-service error.
8. Repository from an application token (request lifetime): register
   `abstract class OperationManager extends EntityManager {}` as
   `{ token: OperationManager, lifetime: "request", *use() { return (yield* dataSource("people")).createQueryRunner().manager; }, dispose: (manager: EntityManager) => manager.queryRunner?.release() }`.
   A handler and a nested service each read
   `yield* repository(PersonSchema, serviceKey(OperationManager, this))`
   (with facts, because tests emulate the compiler). In one dispatch both
   repositories have the same `.manager`, the operation's manager. The next
   dispatch gets a different manager. Its query runner is released when the
   dispatch ends.

**Command.** `pnpm vitest run packages/typeorm`.

**Docs.** `packages/typeorm/README.md`: the host builds the `DataSource` and
initializes `reflect-metadata` when TypeORM needs it (the package never
does); ownership and destroy rules; names; `dataSource(name)`; the
`repository(entity, connection?)` shorthand (connection name, connection
token or `serviceKey(Token)`, default `DataSource` when omitted) and that it registers
nothing;
and that managers and transactions are plain TypeORM, with the manager
passed explicitly inside transactions. Also the package registration docs.
ROADMAP item 05: replace "Finish TypeORM and Drizzle around a shared
connection and unit-of-work contract while keeping each ORM's query API."
with "TypeORM and Drizzle packages own only each named connection's lifetime
and inject the ORM's own object; each ORM keeps its own query, repository and
transaction API." Replace "Transactions stay explicit and nested services on
that connection join the active transaction." with "Transactions stay
explicit and use each ORM's own API; MikroORM's own context lets nested
services join."

**Status line.** `**Status.** Done: 05.1–05.3. Next: 05.4. Plan: [05](./plans/05-named-orm-connections.md).`

**Adoption.** Refresh and re-evaluate the `unhelpful` rows for the new package.
Extend the "ORM connections" note: "`@efkit/typeorm` injects the host's
`DataSource` as-is, destroys it at shutdown only when Efkit initialized it, and
offers `repository(entity, connection?)` as an Effect over TypeORM's own
`getRepository`."

**Commit.** `feat(typeorm): manage named TypeORM data sources`

## 05.4 `@efkit/drizzle`

**API.** The host builds the Drizzle database; Efkit owns its lifetime and
injects it as-is.

```ts
@UseDrizzle(
  function* () {
    const client = new PGlite((yield* serviceKey(Settings)).peopleUrl);
    return { database: drizzle(client), close: () => client.close() };
  },
  { name: "people" },
)
class DatabaseModule {}

const PeopleDb = drizzleDatabase<PgliteDatabase>("people");

class People {
  *create(name: string) {
    // Plain Drizzle: the database the factory returned.
    const db = yield* PeopleDb;
    yield* Effect.promise(() =>
      db.transaction(async (tx) => {
        await tx.insert(people).values({ name });
      }),
    );
  }
}
```

**Package.** `packages/drizzle`, name `@efkit/drizzle`. Peers: `@efkit/core`
(`workspace:^`) and `effect: ^4.2.0`. The source does not import
`drizzle-orm`, so it needs no `drizzle-orm` peer. Dev pins:
`drizzle-orm: 0.45.4`, `@electric-sql/pglite` (current, via `npm view`),
`effect: 4.2.0`, `@efkit/app`, `@efkit/core`, `@efkit/events`
(`workspace:*`). Register it with
[Adding a package](#adding-a-package-053-054).

**Source.** One value export per file.

1. `src/runtime/connection-key.ts` and
   `src/contracts/consts/default-connection.ts`, as in
   [Connection keys](#connection-keys-each-package-has-its-own).
2. `src/types/drizzle.ts`:

   ```ts
   export interface DrizzleOptions<Db> {
     /** The Drizzle database, injected as-is. */
     readonly database: Db;
     /** Closes the driver client at shutdown; omit when the host owns the client. */
     readonly close?: () => Promise<void> | void;
   }
   ```

3. `src/runtime/drizzle-database.ts`:

   ```ts
   /** The Drizzle database registered under `name` by UseDrizzle; `Db` is asserted by the caller. */
   export function drizzleDatabase<Db>(name: string = defaultConnection): Context.Key<never, Db> {
     return connectionKey("drizzle", name);
   }
   ```

4. `src/decorators/use-drizzle.ts`: an options-first `createDecorator`,
   like `UseTypeOrm` in 05.3, with options `DrizzleOptions<unknown>` and
   statics `{ readonly name?: string } | undefined`, written
   `createDecorator<DrizzleOptions<unknown>, DrizzleStatics>({ … })`.
   `decorate` registers
   `UseLayer({ token: drizzleDatabase(statics?.name ?? defaultConnection), *use() { return yield* acquire(yield* options); } })`,
   where the private `acquire(resolved)` is
   `Effect.map(Effect.acquireRelease(Effect.succeed(resolved), (value) => value.close ? Effect.orDie(Effect.tryPromise({ try: async () => value.close!(), catch: (error) => error })) : Effect.void), (value) => value.database)`.
   The caller states `Db` when reading, through `drizzleDatabase<Db>(name)`.
5. `src/index.ts`: export `UseDrizzle`, `drizzleDatabase` and the
   `DrizzleOptions` type.

**Tests.** `packages/drizzle/test/drizzle.test.ts` with
`import { PGlite } from "@electric-sql/pglite"` and
`import { drizzle } from "drizzle-orm/pglite"`. Create tables with
``database.execute(sql`create table person (id serial primary key, name text not null)`)``.

1. Two named connections (two PGlite instances): `app.get(drizzleDatabase("people"))`
   is the exact database the factory returned, and the data is separate.
2. A factory provider
   `*use() { return yield* drizzleDatabase("people"); }`
   receives the same object.
3. An `@On` handler reads `yield* drizzleDatabase("people")` during dispatch
   (05.1) and runs a query.
4. `close` runs once at `app.shutdown()`. When the second connection's factory
   throws, the first connection's `close` runs. Without `close`, shutdown
   succeeds and leaves the client open.
5. Errors: duplicate name fails with `Duplicate provider` naming
   `efkit/drizzle/connection/people`; a factory `*use() { return yield* drizzleDatabase("nope"); }`
   fails with `Missing provider`; `{ name: "1bad" }` throws at decoration.

**Command.** `pnpm vitest run packages/drizzle`.

**Docs.** `packages/drizzle/README.md`: options, names,
`drizzleDatabase<Db>(name)`, `close`, and that queries and transactions are
plain Drizzle, with `tx` passed explicitly. Also the package registration
docs.

**Status line.** `**Status.** Done.`
Change the mermaid node to `n05["05 Named ORM connections (done)"]`.

**Adoption.** Refresh and re-evaluate the `unhelpful` rows for the new package.
Extend the "ORM connections" note: "`@efkit/drizzle` injects the host's
Drizzle database as-is and runs the host's `close` at shutdown."

**Commit.** `feat(drizzle): manage named Drizzle databases`
