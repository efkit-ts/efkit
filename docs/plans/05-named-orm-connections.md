# Plan 05: named ORM connections, TypeORM and Drizzle

**Status: plan.** Proposed work for [ROADMAP](../ROADMAP.md) item 05.
Orchestrator: [foundation 03–07](./foundation-03-07.md). Requires plans 03
and 04 to be committed: 05.1 uses `ScopedProvider` (03.2), `OperationScope`
(03.3/03.4) and the `DispatchRoute` fields added in 04.2.

## Every task ends the same way

Details: [per-task procedure](./foundation-03-07.md#per-task-procedure).

1. Targeted tests, then `pnpm typecheck`, `pnpm lint`,
   `pnpm exec oxfmt <changed files>`, `pnpm format:check`, `pnpm docs:check`.
2. Benchmark gate when listed ([procedure](./foundation-03-07.md#benchmark-gate);
   record the baseline **before** editing).
3. Docs edits listed per task.
4. ROADMAP: set the item 05 status paragraph to the task's **Status line**
   ([rules](./foundation-03-07.md#updating-the-roadmap)), and apply any
   roadmap text change the task lists.
5. Adoption: `node .agents/skills/effect-api-table/scripts/refresh.mjs`. For a
   new package, re-evaluate the `unhelpful` rows. Add the task's note, then
   run `refresh.mjs --check`
   ([rules](./foundation-03-07.md#updating-the-adoption-tracker)).
6. `git add <this task's files>` (plus `pnpm-lock.yaml` if manifests changed),
   then `git commit` with the task's message and `Roadmap 05.x.` in the body.
   `git status --short` must be empty.

## Design rule

**Effect manages each connection's lifetime. Services receive the ORM's own
object, unchanged.**

- Each ORM package acquires its connection per name with `useEffect` and
  `Effect.acquireRelease`, registers it under a key for that name, and
  releases it at shutdown. The value is the ORM's native object: MikroORM's
  `MikroOrmDatabase` (a thin wrapper that already exists), TypeORM's
  `DataSource`, or the Drizzle database.
- The three packages share **no interface and no package**. An ORM's users
  keep that ORM's query, transaction and repository APIs. This matches the
  workspace: there are `http-*` and `rpc-*` adapter families, but on purpose
  no `db-*` family.
- Repository registration and per-execution forking exist only where the ORM
  has them: MikroORM. TypeORM and Drizzle transactions use the ORM's own API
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
  `UseMikroOrm(options)` (direct or `{ inject, useFactory }` options, no
  name), `UseRepository(entity, token)` and `MikroOrmDatabase` (`fork`,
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
  The tracker's decision notes reject projecting it for class services
  because of its cost. 05.1 adds a narrow projection for Effect keys, which
  is how services read connection and repository keys inside handlers.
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

The default name is `"default"` in every package. Check that core's
`tokenName` prints the key id, so duplicate and missing errors read
`Duplicate provider: efkit/<orm>/connection/<name>`. If it prints something
else, assert what it prints in the tests.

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
   }
   ```

   Export it wherever `OperationScope` is exported.

2. `packages/core/src/services/effect-module-effect-context.ts`: class
   `EffectModuleEffectContext extends ModuleEffectContext` with
   `attach(project: (owner: ModuleClass, incoming: Context.Context<never>) => Context.Context<never> | undefined)`.
   A second `attach` throws `"Module Effect context is already initialized"`.
   `project(...)` delegates, and throws
   `"Module Effect context is not initialized"` before attach. Follow
   [effect-di-container.ts](../../packages/core/src/services/effect-di-container.ts).
3. Default provider in `#defaults` of
   [default-module-composer.ts](../../packages/core/src/services/default-module-composer.ts):
   `{ token: ModuleEffectContext, useFactory: () => new EffectModuleEffectContext() },`.
4. [effect-runtime-session.ts](../../packages/core/src/services/effect-runtime-session.ts):
   - `RuntimeViews`: add `keyed: Map<ModuleClass, Context.Context<never> | undefined>`,
     create it in `runtimeViews()`, and clear it in `invalidate()`.
   - Add `function keyedFor(state: RuntimeState, owner: ModuleClass)`:
     1. Return the cached value when `state.views.keyed.has(owner)`.
     2. Collect into `const values = new Map<string, unknown>()`: for each
        `[token, binding]` of `state.keyed`, skip read-only tokens
        (`isReadonlyToken(token, state.readonlyTokens)`), skip
        `binding.value instanceof ScopedProvider`, skip when
        `!canAccessProvider(owner, binding.owners, state.graph, binding.receivers)`,
        otherwise `values.set(token.key, binding.value)`.
     3. Add the native Layer services the owner can see:
        `layerContext(nativeBindings(state.bindings, state.layerTokens), state.graph, new Set([owner]))`.
        Copy each of its `mapUnsafe` entries into `values`.
     4. `const result = values.size ? Context.makeUnsafe<never>(values) : undefined;`
        cache it only when `state.phase === "open"`, and return it.

     Read `contextForOwners` in the same file first and reuse its helpers if
     they already compute steps 2–3.

   - Add `function projectForOwner(state: RuntimeState, owner: ModuleClass, incoming: Context.Context<never>)`.
     This is the same idea as the existing `projectContext` (which drops
     every managed incoming key) but cheaper and override-preserving:

     ```ts
     const keyed = keyedFor(state, owner);
     let kept: Map<string, unknown> | undefined;
     for (const [key, value] of incoming.mapUnsafe) {
       if (state.managedKeys.has(key) && !keyed?.mapUnsafe.has(key)) {
         kept ??= new Map(incoming.mapUnsafe); // copy only when something must go
         kept.delete(key);
       }
     }
     if (kept === undefined && keyed === undefined) {
       return undefined; // nothing to remove, nothing to add: existing path
     }
     const base = kept ? Context.makeUnsafe<never>(kept) : incoming;
     // Owner services first, incoming second: incoming values for readable keys win.
     return keyed ? Context.merge(keyed, base) : base;
     ```

     The loop walks the small incoming context, not the provider set.

   - In `attach(context)` inside `createRuntimeSession`, after
     `attachContainers(state, scopes)`, look up the instance the same way
     `attachContainers` finds the container and call
     `instance.attach((owner, incoming) => projectForOwner(state, owner, incoming))`.

5. Events wiring. Add an 8th `EventBus` constructor parameter
   `private readonly contexts?: ModuleEffectContext`, plus `contexts` in
   `PreparedBusOptions` (`BusParameters[7]`) and `EventBusPlan`. In
   [configure-events.ts](../../packages/events/src/events/configure-events.ts),
   use `inject: [LifecycleRunner, OperationScope, ModuleEffectContext, ...tokens]`
   and a matching `useFactory`.
6. Add `readonly owner?: ModuleClass | undefined;` to `DispatchRoute` and pass
   `owner: route.owner` everywhere `timeout` is passed (plan 04, 04.2 step 6:
   the constructor, `#childFactory`, `#prepareEnveloped`, `prepareEvent`). If
   04.2 is not done yet, add the field in those same four places. Also give
   the **error-handler routes** built in the constructor (the
   `for (const [owner, routes] of errors?.routes ?? [])` loop) `owner` from
   that loop. Error handlers run after the failed handler's context has
   unwound and need their own module's context.
7. In `#runRoute` and `#dispatchChildRoute`, both already inside
   `Effect.withFiber((fiber) => …)`, innermost, directly around
   `route.execute(...)` and before the deadline and operation wrappers:

   ```ts
   const projected =
     route.owner === undefined ? undefined : this.contexts?.project(route.owner, fiber.context);
   if (projected !== undefined) {
     execution = Effect.provideContext(execution, projected);
   }
   ```

   `projected` is the complete context. It already contains the incoming
   entries the owner may keep, including `Scope`, references and
   `CurrentOperation`.

**Tests.**

1. New `packages/events/test/owner-context.test.ts`. Define a key the way
   `node_modules/effect/AGENTS.md` shows for `Context.Service`, for example
   `class Greeting extends Context.Service<Greeting, { readonly text: string }>()("test/Greeting") {}`.
   - Module `Greetings` declares `@UseLayer({ token: Greeting, useValue: { text: "hi" } })`
     and a handler `*handle() { return (yield* Greeting).text; }`. Dispatching
     returns `"hi"`.
   - A sibling module's handler that cannot see `Greeting` fails with a
     missing-service error.
   - A handler that dispatches into another module's handler: the child sees
     its own module's keys.
   - No leak: module A's handler (A owns private key `Secret`) dispatches into
     module B's handler, and B cannot see `Secret`. B's `yield* Secret` fails
     with a missing-service error. Run it once with B owning no keys at all
     and once with B owning its own key.
   - Overrides survive: a handler in A runs
     `Effect.provideService(child, Greeting, { text: "override" })` around a
     dispatch into another A handler that reads `Greeting`. The child sees
     `"override"`.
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

## 05.2 Named MikroORM connections and repository keys

**API after this task.**

```ts
@Module()
@UseMikroOrm(peopleOptions, { name: "people" }) // name defaults to "default"
@UseRepository(Person, { connection: "people" }) // connection defaults to "default"
@UseLayer(People)
class PeopleModule {}

class People {
  *add(name: string) {
    const database = yield* MikroOrmDatabase.key("people"); // fork / transaction as today
    const persons = yield* repository(Person); // PersonRepository, bound to "people"
    // Shorthand for `(yield* MikroOrmDatabase.key("people")).orm.em`.
    const manager = yield* entityManager("people");
    return yield* database.transaction(async () => {
      const person = persons.create({ name });
      await manager.flush(); // resolves to the transaction's fork, as today
      return person.id;
    });
  }
}
```

`UseMikroOrm(options)` and `UseRepository(entity, token)` keep working
unchanged. The default connection still registers the `MikroOrmDatabase`,
`MikroORM` and `EntityManager` class tokens, so `yield* serviceKey(EntityManager)`
keeps working for `"default"`. Class tokens are unique per application, so
for a named connection `entityManager(name)` is a shorthand for
`(yield* MikroOrmDatabase.key(name)).orm.em`; `entityManager()` returns the
same object as `serviceKey(EntityManager)`. Both are MikroORM's context-aware
manager, **not** an automatic per-request fork: they resolve to the current
fork only inside `database.fork(...)` or `database.transaction(...)`
callbacks, and throw MikroORM's `ValidationError` outside them, as today.
Forking, transactions and repositories stay MikroORM's own behavior; this task
only adds names, keys and the shorthand.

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
   - Signature:
     `UseMikroOrm(options, { name = defaultConnection }: { readonly name?: string } = {})`.
     Validate the name eagerly by calling `MikroOrmDatabase.key(name)` at
     decoration time.
   - `initialize(options, name)`: if `options.contextName !== undefined`, throw
     `TypeError("Use the UseMikroOrm name option instead of contextName")`.
     Pass `contextName: name`, and construct `new MikroOrmDatabase(orm, name)`.
   - Register the acquired database under `MikroOrmDatabase.key(name)` (same
     `useEffect` + `acquireRelease` as today).
   - When `name === defaultConnection`, also register
     `{ token: MikroOrmDatabase, inject: [MikroOrmDatabase.key()], useFactory: (database: MikroOrmDatabase) => database }`
     and keep the existing `MikroORM` and `EntityManager` factories.
5. New `src/runtime/repository.ts`:

   ```ts
   const keys = new WeakMap<object, Context.Key<never, unknown>>();
   let sequence = 0;

   export function repository<Entity extends object>(
     entity: EntityClass<Entity> | EntitySchema<Entity>,
   ): Context.Key<never, GetRepository<Entity, EntityRepository<Entity>>> {
     let key = keys.get(entity);
     if (!key) {
       const name = "name" in entity ? String(entity.name) : "entity";
       key = Context.Service<never, unknown>(`efkit/mikro-orm/repository/${name}#${sequence++}`);
       keys.set(entity, key);
     }
     return key as never;
   }
   ```

   Check that `GetRepository`, `EntityClass` and `EntitySchema` exist in
   `node_modules/@mikro-orm/core` (v7.2.13) and use the exported names. The
   type must make `yield* repository(User)` return `UserRepository` for an
   entity defined with `repository: () => UserRepository`. Add a type-level
   assertion in the test.

   Add a second overload that takes the manager to read from:

   ```ts
   // `const persons = yield* repository(Person, serviceKey(OperationEntityManager));`
   export function repository<Entity extends object>(
     entity: EntityClass<Entity> | EntitySchema<Entity>,
     manager: Yieldable<EntityManager>,
   ): Effect.Effect<GetRepository<Entity, EntityRepository<Entity>>>;
   ```

   The implementation is
   `Effect.gen(function* () { return (yield* manager).getRepository(entity); })`.
   `manager` is typically `serviceKey(SomeManagerToken)` written in the
   calling class method. The compiler records that token as the class's
   dependency (validated at bootstrap) and rewrites the call to the instance's
   binding: a value for a singleton manager, or plan 03's lazy per-operation
   read for a request-scoped one. The compiler analyzes `serviceKey(Token)`
   calls in method bodies even when they are passed as arguments (see the
   `() => serviceKey(Counter)` case in
   [compiler.test.ts](../../packages/compiler/test/compiler.test.ts)); check
   this again before relying on it. Never pass a bare class
   (`repository(Person, OperationEntityManager)`): the compiler would not see
   a dependency, and a plain function cannot read class services. Define
   `Yieldable<T>` as whatever type accepts both `Context.Key<never, T>` (the
   declared type of `serviceKey(Token)`) and `Iterable<never, T>` (the bound
   form). Look for an existing type in `node_modules/effect/src/Effect.ts`
   (for example `Effect.Yieldable`) before declaring one. This form needs no
   `UseRepository`: the entity must already be known to that manager's ORM
   (`entities` option, or a `UseRepository` registration on that connection).
   MikroORM caches repositories per manager, so repeated calls in one
   operation return the same repository object.

6. [use-repository.ts](../../packages/mikro-orm/src/decorators/use-repository.ts):
   keep the `(entity, token)` overload and add
   `(entity: EntityClass<E> | EntitySchema<E>, options?: { readonly connection?: string })`.
   The second argument is the legacy token when it is a function, a symbol or
   `Context.isKey(value)`. The new form returns:

   ```ts
   UseLayer({
     token: repository(entity),
     inject: [MikroOrmDatabase.key(options?.connection ?? defaultConnection)],
     useFactory: (database: MikroOrmDatabase) => {
       if (!isRegistered(database.orm, entity)) {
         database.orm.discoverEntity(entity);
       }
       return database.orm.em.getRepository(entity);
     },
   });
   ```

   Do **not** use `getMetadata().find(entity)` as the registration test. For an
   `EntitySchema` it returns the schema's own `meta` even when the ORM has not
   registered it
   (`node_modules/.pnpm/@mikro-orm+core@7.2.13/node_modules/@mikro-orm/core/metadata/MetadataStorage.js`,
   `find`). Write a private helper `isRegistered(orm, entity)` in the same
   file. It returns true when any value of `orm.getMetadata().getAll()` has
   `meta.class === entity`, or `meta.class === entity.meta.class` for an
   `EntitySchema`. Check `getAll` and `discoverEntity` in the installed
   typings and adapt the call shapes. Discovery at registration mirrors
   `autoLoadEntities` in `@mikro-orm/nestjs` and `@nestjs/typeorm`: a
   connection can start with `entities: []`.

7. New `src/runtime/entity-manager.ts`:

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

   It is an Effect, not a DI key: it registers nothing, so `app.get` and
   factory `inject` lists keep using `MikroOrmDatabase.key(name)` (or the
   default `EntityManager` class token). The name is validated when
   `entityManager` is called, through `MikroOrmDatabase.key(name)`.

8. Export `repository` and `entityManager` from
   [index.ts](../../packages/mikro-orm/src/index.ts).

**Tests.** New `packages/mikro-orm/test/named-connections.test.ts`, using the
entity style of mikro-orm.test.ts (`defineEntity`, custom repository classes).

1. Two connections, `people` and `audit`. Each is
   `{ driver: SqliteDriver, dbName: ":memory:", entities: [], discovery: { warnWhenNoEntities: false } }`
   (adapt if MikroORM requires a different flag), with
   `@UseRepository(Person, { connection: "people" })` and
   `@UseRepository(AuditEntry, { connection: "audit" })`. Create each schema
   with `app.get(MikroOrmDatabase.key(name)).orm.schema.create()`.
2. `app.get(repository(Person))` is a `PersonRepository`, and a factory
   provider with `inject: [repository(Person)]` receives the same object.
3. Isolation: inside a people transaction that fails after writing a person,
   also write an audit entry through the audit database. The person is
   absent afterwards and the audit entry persists.
4. Join (MikroORM's own context): inside
   `app.get(MikroOrmDatabase.key("people")).transaction(async (em) => …)`, a
   nested service's repository sees the transaction
   (`repository.getEntityManager().getContext() === em`).
5. Dispatch: an `@On` handler in the module that registered `Person` reads
   `yield* repository(Person)` during `bus.dispatchEffect` (05.1).
6. Errors:
   - two `UseMikroOrm(…, { name: "people" })` fail with `Duplicate provider`
     naming the people connection key;
   - `@UseRepository(Person, { connection: "nope" })` fails with
     `Missing provider` naming the nope key;
   - a second `UseRepository(Person, …)` fails with `Duplicate provider`;
   - `contextName` in options fails with the step 4 `TypeError`;
   - `{ name: "1bad" }` throws `Invalid mikro-orm connection name` at
     decoration.
7. Acquisition failure: the second connection's factory throws. Bootstrap
   fails, and the first connection's `orm.close` (spied through `vi.spyOn` on
   `MikroORM.prototype.close`, or a counter) ran.
8. The existing `mikro-orm.test.ts` passes unchanged, including its
   `serviceKey(EntityManager)` reads on the default connection.
9. Named managers: inside an `invoke`d service method,
   `yield* entityManager("people")` is
   `app.get(MikroOrmDatabase.key("people")).orm.em` and differs from
   `yield* entityManager("audit")`; with no provider for `"nope"`,
   `yield* entityManager("nope")` fails with a missing-service error. A
   service reads `yield* entityManager("people")` before calling
   `database.transaction(async (em) => …)`. Inside the callback,
   `manager.getContext() === em`, matching the existing default-connection
   test. `yield* entityManager()` with no name equals the `EntityManager`
   class token value. Also assert: inside a people `fork`, the people manager's
   `getContext()` is the fork (not the global manager), and is the same fork
   after an `await`; inside a people `fork` or `transaction`, the audit
   manager's `getContext()` still throws MikroORM's `ValidationError`
   (connections do not share forks); outside any callback, the people
   manager's `getContext()` throws `ValidationError`; two separate `fork`
   calls see two distinct managers.
10. One fork per operation (application recipe, built on plan 03's request
    lifetime; no package code). Register in the test module:

    ```ts
    abstract class OperationEntityManager extends EntityManager {}

    @UseLayer({
      token: OperationEntityManager,
      lifetime: "request",
      inject: [EntityManager],
      useFactory: (em: EntityManager) => em.fork(),
      dispose: (em: EntityManager) => em.clear(),
    })
    ```

    A handler and two nested Effect-style services (generator methods; use
    `serviceKey(OperationEntityManager, this)` plus facts) each read the token
    during one `bus.dispatchEffect`. All three get the same fork. A second
    dispatch gets a different fork. A `Person` loaded by the handler is the
    same object the innermost service loads (one identity map). The fork works
    with no `database.fork` callback, and `fork.begin()` / `fork.rollback()`
    around writes from all three services rolls all of them back. Reading the
    token outside an operation fails with plan 03's
    `needs an active operation` error.

11. Repository from a manager source: with test 10's recipe, a handler and a
    nested service each read
    `yield* repository(Person, serviceKey(OperationEntityManager, this))`.
    Declare `OperationEntityManager` in the class facts, because the test
    emulates the compiler. In one dispatch both get the same object, and it is
    `fork.getRepository(Person)` of that operation's fork. The next dispatch
    gets a different one. With the singleton,
    `yield* repository(Person, serviceKey(EntityManager, this))` is
    `orm.em.getRepository(Person)`. The one-argument `repository(Person)`
    still returns the registered key (earlier tests unchanged).

**Command.** `pnpm vitest run packages/mikro-orm`.

**Docs.**

- [mikro-orm README](../../packages/mikro-orm/README.md): connection names,
  `MikroOrmDatabase.key`, the `entityManager(name)` shorthand (same object as
  `serviceKey(EntityManager)` for the default connection; context-aware, not an
  automatic fork), the `repository()` key and its typing, entity
  discovery at repository registration, one registration per entity,
  `app.get`/`inject`/handler reads, and the default class tokens. Update the
  README example to show both the default `serviceKey(EntityManager)` and a
  named `entityManager("people")`. Add a `## One fork per operation` section
  with the recipe from test 10, and state its rules:
  - It needs its own token, because `EntityManager` is already the singleton.
  - Every service in one operation (HTTP request, message, command) shares the
    fork, Effect-style or Promise-style, with no `database.fork` callback.
  - Transactions on it use `fork.begin()` / `commit()` / `rollback()` or
    `fork.transactional(...)`.
  - `em.fork()` defaults to `useContext: false`, so the fork does not join a
    `database.transaction(...)` opened elsewhere.
  - Parallel fibers in one operation share it, so do not flush concurrently.
  - Get repositories on the fork with
    `yield* repository(Person, serviceKey(OperationEntityManager))`, which
    is the same as `fork.getRepository(Person)`. Omitting the second argument
    keeps the registered default repository.
- [PACKAGES.md](../PACKAGES.md) `@efkit/mikro-orm`: add
  `packages/mikro-orm/src/runtime/repository.ts`,
  `packages/mikro-orm/src/runtime/entity-manager.ts` and
  `packages/mikro-orm/src/runtime/connection-key.ts`.
- ROADMAP item 05: replace "Reject a second registration of the same entity
  where both are visible; use separate modules for one entity on two
  connections." with "Register each entity once per application; a second
  registration fails as a duplicate provider."

**Status line.** `**Status.** Done: 05.1, 05.2. Next: 05.3. Plan: [05](./plans/05-named-orm-connections.md).`

**Adoption.** Refresh. Add under **In use**:

> **ORM connections:** each ORM package acquires its connections per name with
> `Effect.acquireRelease` and registers them under one `Context.Service` key
> per name. `@efkit/mikro-orm` also registers each entity repository under a
> `Context.Service` key from `repository(entity)`, read with `yield*` in hooks,
> `app.provide` and handler dispatch; `entityManager(name)` is an Effect
> shorthand over the connection key.

**Commit.** `feat(mikro-orm): add named connections and repository keys`

## 05.3 `@efkit/typeorm`

**API.** The host builds the `DataSource`; Efkit owns its lifetime and injects
it as-is.

```ts
@UseTypeOrm(
  { inject: [Settings], useFactory: (settings) => new DataSource(peopleOptions(settings)) },
  { name: "people" },
)
class DatabaseModule {}

class People {
  *rename(id: number, name: string) {
    // Shorthand for `(yield* dataSource("people")).getRepository(Person)`.
    const persons = yield* repository(Person, dataSource("people")); // omit → default DataSource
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
  `repository(entity, source?)` is only a shorthand: it yields `source` (a
  connection token such as `dataSource("people")`, or `serviceKey(Token)` for
  an application's own `DataSource` or `EntityManager` token; omitted means
  `dataSource()`) and calls TypeORM's own `getRepository`. It registers
  nothing and returns exactly what `getRepository(entity)` on that object
  returns. This mirrors MikroORM's `repository(entity, manager)` in 05.2. Users call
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
   export function UseTypeOrm<const Deps extends readonly Token[] = []>(
     options: LazyOptions<DataSource, Deps>,
     { name = defaultConnection }: { readonly name?: string } = {},
   ) {
     const key = dataSource(name); // validates the name at decoration
     // Resolve `factory` and `inject` from LazyOptions exactly as UseMikroOrm does.
     return UseLayer({
       token: key,
       inject,
       useEffect: (...dependencies: never[]) =>
         Effect.acquireRelease(
           Effect.tryPromise({
             try: async () => {
               const source = factory(...dependencies);
               const owned = !source.isInitialized;
               if (owned) await source.initialize();
               return { source, owned };
             },
             catch: (error) => error,
           }),
           ({ source, owned }) =>
             owned && source.isInitialized
               ? Effect.orDie(
                   Effect.tryPromise({ try: () => source.destroy(), catch: (error) => error }),
                 )
               : Effect.void,
         ).pipe(Effect.map(({ source }) => source)),
     });
   }
   ```

   Efkit destroys only a `DataSource` it initialized: "explicit disposal wins;
   externally owned values are not disposed" (core rule). A host that
   initialized its `DataSource` before bootstrap keeps ownership. Check the
   `LazyOptions` handling in
   [use-mikro-orm.ts](../../packages/mikro-orm/src/decorators/use-mikro-orm.ts)
   and reuse its detection of `{ inject, useFactory }`; a `DataSource`
   instance has no `useFactory` property.

4. `src/runtime/repository.ts`:

   ```ts
   import type { EntityTarget, ObjectLiteral, Repository } from "typeorm";

   /** Anything with TypeORM's `getRepository`: a `DataSource` or an `EntityManager`. */
   interface RepositorySource {
     getRepository<Entity extends ObjectLiteral>(target: EntityTarget<Entity>): Repository<Entity>;
   }

   /**
    * Shorthand for `(yield* source).getRepository(entity)`. `source` is a
    * connection token (`dataSource("people")`) or `serviceKey(Token)` in the
    * calling class method; omitted, it is the default `DataSource`.
    * Registers nothing; TypeORM caches repositories per manager.
    */
   export function repository<Entity extends ObjectLiteral>(
     entity: EntityTarget<Entity>,
     source: Yieldable<RepositorySource> = dataSource(),
   ): Effect.Effect<Repository<Entity>> {
     return Effect.gen(function* () {
       return (yield* source).getRepository(entity);
     });
   }
   ```

   Use the same `Yieldable<T>` type as MikroORM's 05.2 overload: it must
   accept both `Context.Key<never, T>` (what `dataSource(name)` and the
   declared type of `serviceKey(Token)` are) and `Iterable<never, T>` (the
   compiler-bound form of `serviceKey`). Each package declares or imports it
   on its own; do not share it across packages. It is an Effect, not a DI
   key, so `app.get` and factory `inject` lists use `dataSource(name)` and
   call `getRepository` themselves. Never pass a bare class as `source`:
   wrap an application token in `serviceKey(...)` so the compiler records
   and binds the dependency.

5. `src/index.ts`: export `UseTypeOrm`, `dataSource` and `repository`.

**Tests.** `packages/typeorm/test/typeorm.test.ts`. Host factories build
`new DataSource({ type: "sqljs", entities: [PersonSchema], synchronize: true })`.

1. Two named connections: `app.get(dataSource("people"))` is the exact object
   the people factory returned, and differs from the audit one. Data written
   through one is absent from the other.
2. A factory provider with `inject: [dataSource("people")]` receives the same
   object.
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
   that injects `dataSource("nope")` fails with `Missing provider`.
   `{ name: "1bad" }` throws `Invalid typeorm connection name` at decoration.
7. Repository shorthand: inside a handler or an `invoke`d service method,
   `yield* repository(PersonSchema, dataSource("people"))` is the same object
   as `app.get(dataSource("people")).getRepository(PersonSchema)`.
   `yield* repository(PersonSchema)` reads the `default` connection. Writes
   through it land in the people database only. With no provider for
   `"nope"`, `yield* repository(PersonSchema, dataSource("nope"))` fails with
   a missing-service error.
8. Repository from an application token (plan 03 request lifetime): register
   `abstract class OperationManager extends EntityManager {}` as
   `{ token: OperationManager, lifetime: "request", inject: [dataSource("people")], useFactory: (source: DataSource) => source.createQueryRunner().manager, dispose: (manager: EntityManager) => manager.queryRunner?.release() }`.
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
`repository(entity, source?)` shorthand (connection token or
`serviceKey(Token)`, default `DataSource` when omitted) and that it registers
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
offers `repository(entity, source?)` as an Effect over TypeORM's own
`getRepository`."

**Commit.** `feat(typeorm): manage named TypeORM data sources`

## 05.4 `@efkit/drizzle`

**API.** The host builds the Drizzle database; Efkit owns its lifetime and
injects it as-is.

```ts
@UseDrizzle(
  {
    inject: [Settings],
    useFactory: (settings) => {
      const client = new PGlite(settings.peopleUrl);
      return { database: drizzle(client), close: () => client.close() };
    },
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

4. `src/decorators/use-drizzle.ts`:
   `UseDrizzle<Db, const Deps extends readonly Token[] = []>(options: LazyOptions<DrizzleOptions<Db>, Deps>, { name = defaultConnection } = {})`.
   It registers `UseLayer({ token: drizzleDatabase(name), inject, useEffect })`.
   `useEffect` runs
   `Effect.acquireRelease(Effect.try({ try: () => factory(...dependencies), catch: (error) => error }), (options) => options.close ? Effect.orDie(Effect.tryPromise({ try: async () => options.close!(), catch: (e) => e })) : Effect.void)`
   and maps to `options.database`. This is the roadmap's "acquire the Drizzle
   connection with `useEffect`".
5. `src/index.ts`: export `UseDrizzle`, `drizzleDatabase` and the
   `DrizzleOptions` type.

**Tests.** `packages/drizzle/test/drizzle.test.ts` with
`import { PGlite } from "@electric-sql/pglite"` and
`import { drizzle } from "drizzle-orm/pglite"`. Create tables with
``database.execute(sql`create table person (id serial primary key, name text not null)`)``.

1. Two named connections (two PGlite instances): `app.get(drizzleDatabase("people"))`
   is the exact database the factory returned, and the data is separate.
2. A factory provider with `inject: [drizzleDatabase("people")]` receives the
   same object.
3. An `@On` handler reads `yield* drizzleDatabase("people")` during dispatch
   (05.1) and runs a query.
4. `close` runs once at `app.shutdown()`. When the second connection's factory
   throws, the first connection's `close` runs. Without `close`, shutdown
   succeeds and leaves the client open.
5. Errors: duplicate name fails with `Duplicate provider` naming
   `efkit/drizzle/connection/people`; an injected `drizzleDatabase("nope")`
   fails with `Missing provider`; `{ name: "1bad" }` throws at decoration.

**Command.** `pnpm vitest run packages/drizzle`.

**Docs.** `packages/drizzle/README.md`: options, names,
`drizzleDatabase<Db>(name)`, `close`, and that queries and transactions are
plain Drizzle, with `tx` passed explicitly. Also the package registration
docs.

**Status line.** `**Status.** Done. Plan: [05](./plans/05-named-orm-connections.md).`
Change the mermaid node to `n05["05 Named ORM connections (done)"]`.

**Adoption.** Refresh and re-evaluate the `unhelpful` rows for the new package.
Extend the "ORM connections" note: "`@efkit/drizzle` injects the host's
Drizzle database as-is and runs the host's `close` at shutdown."

**Commit.** `feat(drizzle): manage named Drizzle databases`
