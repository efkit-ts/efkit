# @efkit/mikro-orm

Scoped MikroORM initialization, named connections, isolated units of work and
repository shorthands. Install `@mikro-orm/core` and the MikroORM driver for
your database alongside this package. The example uses `@mikro-orm/sqlite`:

```ts
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { MikroOrmDatabase, repository, UseMikroOrm, UseRepository } from "@efkit/mikro-orm";
import { EntityManager, EntityRepository, defineEntity, p } from "@mikro-orm/core";
import { SqliteDriver } from "@mikro-orm/sqlite";

class PersonRepository extends EntityRepository<Person> {}
const personSchema = defineEntity({
  name: "Person",
  properties: { id: p.integer().primary(), name: p.string() },
  repository: () => PersonRepository,
});
class Person extends personSchema.class {}
personSchema.setClass(Person);

class DatabaseSettings {
  readonly path = "people.sqlite";
}

class People {
  *add(name: string) {
    const database = yield* serviceKey(MikroOrmDatabase);
    const manager = yield* serviceKey(EntityManager);
    return yield* database.transaction(async () => {
      const person = manager.create(Person, { name });
      await manager.flush();
      return person.id;
    });
  }

  *list() {
    const database = yield* serviceKey(MikroOrmDatabase);
    const people = yield* repository(Person);
    return yield* database.fork(() => people.findAll());
  }

  *named(name: string) {
    const database = yield* MikroOrmDatabase.key("people");
    const people = yield* repository(Person, "people");
    return yield* database.fork(() => people.findOne({ name }));
  }
}

@Module()
@UseLayer(DatabaseSettings)
@UseMikroOrm(function* () {
  const settings = yield* serviceKey(DatabaseSettings);
  return { driver: SqliteDriver, dbName: settings.path, entities: [Person] };
})
@UseMikroOrm(
  { driver: SqliteDriver, dbName: "people.sqlite", entities: [Person] },
  { name: "people" },
)
@UseRepository(Person, PersonRepository)
@UseLayer(People)
class PeopleModule {}
```

`UseMikroOrm` also accepts a configuration object directly. A generator runs
once while the `MikroOrmDatabase` provider is acquired, not when the decorator is
evaluated, and may read owner-visible services with `yield*`.
The ORM, `EntityManager` and `MikroOrmDatabase` are application-scoped services.
Use `@efkit/compiler` for class-method `serviceKey` wiring.

## Connections

`UseMikroOrm(options, { name })` registers one connection per name. The name
defaults to `"default"` and must match `^[A-Za-z][A-Za-z0-9_-]*$`. Each
connection acquires its own `MikroORM` instance when its provider is acquired
and closes it at shutdown. Pass the name through this option, never through
MikroORM's `contextName` option.

`MikroOrmDatabase.key(name)` is the Effect key of a connection. The default
connection also provides the `MikroOrmDatabase`, `MikroORM` and `EntityManager`
class tokens, so `serviceKey(EntityManager)` reads the default connection.
A duplicate or unknown name fails startup with the key id, for example
`Duplicate provider: efkit/mikro-orm/connection/people`. Entities are known to
the ORM through its own `entities` option; no Efkit registration adds them.

## Repository shorthands

`entityManager(name?)` is `(yield* MikroOrmDatabase.key(name)).orm.em`, and
`repository(entity, manager?)` is `(yield* manager).getRepository(entity)`.
`manager` is a connection name or anything you can `yield*` for an
`EntityManager`, such as `serviceKey(SomeToken)` in a class method. Omitted, it
is the default connection, the same object as `serviceKey(EntityManager)`.
Neither shorthand registers anything. The repository's type comes from the
entity's `repository` option: `yield* repository(Person)` returns
`PersonRepository`, and an entity without one gets `EntityRepository<Entity>`.

The shorthands read a connection key, so they need the Effect context of a
module that can see the connection: a `use` factory, a lifecycle hook,
or handler dispatch. In a lifecycle hook, `module.get(MikroOrmDatabase.key(name))`
also reads the named connection.

`UseRepository(entity, token)` is the way to inject a repository class with
`serviceKey`. It registers the default connection's repository as a normal
provider. A class token must be the repository class configured on the
entity; an incompatible class fails startup. Alternatively, a typed symbol
such as `createToken<EntityRepository<Person>>("people")` works when another
provider's `use` generator reads it with `yield* serviceKey(token)`. Generic
type arguments do not create runtime tokens: use a distinct class or symbol
per entity.

`orm.em` is MikroORM's context-aware manager, not an automatic fork. It and its
repositories resolve to the current fork only inside `fork` or `transaction`
callbacks and throw MikroORM's `ValidationError` outside them. Each connection
has its own context: a unit of work of one connection never contains the
managers of another.

## Units of work

`database.fork(work)` returns an Effect that invokes a synchronous or
Promise-returning callback with a fresh `EntityManager`. Separate calls have
separate identity maps. Unflushed changes are not persisted.
`database.transaction(work)` returns an Effect that begins a transaction on a
fresh fork, flushes and commits on success, and rolls back on failure. The
callback receives that transaction's manager. Within either callback, the
injected `EntityManager` and repositories resolve to the current fork through
MikroORM's own context helpers, including across Promise continuations. Outside
those callbacks, use an explicitly forked manager; the global identity map is
disabled. Custom `context` and `allowGlobalContext: true` options are rejected.

The callback must finish all database work before it returns; do not retain its
manager or start detached work that outlives it. Effects and generators are not
callback results: compose the returned Effect in the caller's fiber instead.
Independent `fork` or `transaction` calls cannot start inside an existing
MikroORM transaction. For nested transactions, use MikroORM's
`em.transactional` inside the callback and follow its propagation rules.

MikroORM's Promise operations cannot be forcibly cancelled. Interruption waits
for the callback to settle; a transaction then rolls back before the Effect
finishes. Commit and rollback are uninterruptible once started. When database
release begins, it rejects new units of work, waits for admitted work, and
closes the ORM exactly once.
Operations performed directly on the exposed ORM outside these units of work
must be drained by their owner before shutdown.

The package uses MikroORM 7's schema-based entity definitions and does not
require `reflect-metadata`. Applications may use the entity-definition
mechanism supported by their chosen MikroORM packages.

## One fork per operation

A request, message or command can share one fork without a `fork` callback.
Register the fork as a request provider and read its token in every service of
the operation:

```ts
import type { EntityManager } from "@mikro-orm/core";

abstract class OperationEntityManager extends EntityManager {}

@Module()
@UseLayer({
  token: OperationEntityManager,
  lifetime: "request",
  *use() {
    return (yield* serviceKey(EntityManager)).fork();
  },
  dispose: (manager: EntityManager) => manager.clear(),
})
class PeopleModule {}

class People {
  *load(name: string) {
    const manager = yield* serviceKey(OperationEntityManager);
    const people = yield* repository(Person, serviceKey(OperationEntityManager));
    yield* Effect.promise(() => manager.begin());
    // ... writes from this service and from the services it calls ...
    yield* Effect.promise(() => manager.rollback());
    return yield* Effect.promise(() => people.findOne({ name }));
  }
}
```

- It needs its own token, because `EntityManager` is already the singleton of
  the default connection.
- Every service in one operation (HTTP request, message, command) shares the
  fork, Effect-style or Promise-style, with no `database.fork` callback.
- Transactions on it use `fork.begin()`, `commit()` and `rollback()` or
  `fork.transactional(...)`.
- `em.fork()` defaults to `useContext: false`, so the fork does not join a
  `database.transaction(...)` opened elsewhere.
- Parallel fibers in one operation share it, so do not flush concurrently.
- Repositories on it come from
  `yield* repository(Person, serviceKey(OperationEntityManager))`. Never pass
  the bare class.
