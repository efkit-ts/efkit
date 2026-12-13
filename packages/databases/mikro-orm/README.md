# @efkit/mikro-orm

[![npm](https://img.shields.io/npm/v/@efkit/mikro-orm/alpha)](https://www.npmjs.com/package/@efkit/mikro-orm)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/databases/mikro-orm)

Scoped MikroORM initialization, named connections, request-scoped managers,
isolated units of work and repository shorthands. Install `@mikro-orm/core` and
the MikroORM driver for your database alongside this package. The example uses
`@mikro-orm/sqlite`:

```ts
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { MikroOrmDatabase, repository, UseMikroOrm, UseRepository } from "@efkit/mikro-orm";
import { EntityManager, EntityRepository, defineEntity, p } from "@mikro-orm/core";
import { SqliteDriver } from "@mikro-orm/sqlite";
import { Effect } from "effect";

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
    const manager = yield* serviceKey(EntityManager);
    return yield* Effect.promise(() => manager.findAll(Person));
  }

  *named(name: string) {
    const people = yield* repository(Person, "people");
    return yield* Effect.promise(() => people.findOne({ name }));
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
The ORM and `MikroOrmDatabase` are application-scoped services. `EntityManager`
is request-scoped. Use `@efkit/compiler` for class-method `serviceKey` wiring.

## Connections

`UseMikroOrm(options, { name })` registers one connection per name. The name
defaults to `"default"` and must match `^[A-Za-z][A-Za-z0-9_-]*$`. Each
connection acquires its own `MikroORM` instance when its provider is acquired
and closes it at shutdown. Pass the name through this option, never through
MikroORM's `contextName` option.

`MikroOrmDatabase.key(name)` is the Effect key of a connection. The default
connection also provides the `MikroOrmDatabase`, `MikroORM` and `EntityManager`
class tokens. A duplicate or unknown name fails startup with the key id, for
example `Duplicate provider: efkit/mikro-orm/manager/people`. Entities are
known to the ORM through its own `entities` option; no Efkit registration adds
them.

## The request-scoped manager

Every connection registers a request-scoped `EntityManager`: one fork per
operation, acquired on the first read and cleared when the operation ends.
A handler and the services it calls, however deeply nested, resolve the same
fork, and separate operations get separate identity maps. Use it directly:

```ts
class People {
  *load(name: string) {
    const manager = yield* serviceKey(EntityManager);
    const person = yield* Effect.promise(() => manager.findOneOrFail(Person, { name }));
    person.name = name;
    yield* Effect.promise(() => manager.flush());
    return person;
  }
}
```

`entityManager(name?)` and `repository(entity, manager?)` read the same fork:
`yield* entityManager("people")` is the named connection's fork, and
`yield* repository(Person, "people")` is its repository. For the default
connection they are the same object as `serviceKey(EntityManager)`.

Inside `database.fork(work)` and `database.transaction(work)` callbacks the
fork follows MikroORM's context, so the injected manager and its repositories
resolve to the callback's manager, including across Promise continuations.
Outside those callbacks, the fork is the operation's own; MikroORM's global
identity map stays disabled. Custom `context` and `allowGlobalContext: true`
options are rejected.

`UseRepository(entity, token)` is the way to inject a repository class with
`serviceKey`. It registers the default connection's repository as a
request-scoped provider. A class token must be the repository class configured
on the entity; an incompatible class fails on the first read. Alternatively, a
typed symbol such as `createToken<EntityRepository<Person>>("people")` works
when another provider's `use` generator reads it with
`yield* serviceKey(token)`. Generic type arguments do not create runtime
tokens: use a distinct class or symbol per entity.

## Units of work

`database.fork(work)` returns an Effect that invokes a synchronous or
Promise-returning callback with a fresh `EntityManager`. Separate calls have
separate identity maps. Unflushed changes are not persisted.
`database.transaction(work)` returns an Effect that begins a transaction on a
fresh fork, flushes and commits on success, and rolls back on failure. The
callback receives that transaction's manager.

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

## A detached operation fork

A fork that must not follow `fork`/`transaction` contexts can be registered
explicitly under its own token:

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
```

- Every service in one operation shares the fork; `em.fork()` defaults to
  `useContext: false`, so it does not join a `database.transaction(...)`
  opened elsewhere.
- Transactions on it use `fork.begin()`, `commit()` and `rollback()` or
  `fork.transactional(...)`.
- Parallel fibers in one operation share it, so do not flush concurrently.
- Repositories on it come from
  `yield* repository(Person, serviceKey(OperationEntityManager))`. Never pass
  the bare class.
