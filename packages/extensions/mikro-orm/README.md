# @efkit/mikro-orm

[![npm](https://img.shields.io/npm/v/@efkit/mikro-orm/alpha)](https://www.npmjs.com/package/@efkit/mikro-orm)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/mikro-orm)

Scoped MikroORM initialization, named connections, request-scoped managers,
isolated units of work and repository shorthands. Install `@mikro-orm/core` and
the MikroORM driver for your database alongside this package. The example uses
`@mikro-orm/sqlite`:

```ts
import { Module, serviceKey, UseLayer } from "@efkit/core";
import {
  MikroOrmDatabase,
  repository,
  repositoryKey,
  UseMikroOrm,
  UseRepository,
} from "@efkit/mikro-orm";
import { EntityManager, defineEntity, p } from "@mikro-orm/core";
import { SqliteDriver } from "@mikro-orm/sqlite";
import { Effect } from "effect";

const personSchema = defineEntity({
  name: "Person",
  properties: { id: p.integer().primary(), name: p.string() },
});
class Person extends personSchema.class {}
personSchema.setClass(Person);

const PersonRepository = repositoryKey(Person);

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

  *find(name: string) {
    const people = yield* serviceKey(PersonRepository);
    return yield* Effect.promise(() => people.findOne({ name }));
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
@UseRepository(Person)
@UseLayer(People)
class PeopleModule {}
```

`UseMikroOrm` also accepts a configuration object directly. A generator
resolves once when the database provider is acquired, in the declaring module's
scope, so it may read that module's services with `yield*`.
`MikroOrmDatabase` is application-scoped and `EntityManager` is request-scoped.
Use `@efkit/compiler` for class-method `serviceKey` wiring.

## Connections

`UseMikroOrm(options, { name })` registers one connection per name. The name
defaults to `"default"` and must match `^[A-Za-z][A-Za-z0-9_-]*$`. Each
connection acquires its own `MikroORM` instance when its provider is acquired
and closes it at shutdown. Pass the name through this option, never through
MikroORM's `contextName` option.

The connection's providers belong to the declaring module, so the modules
that import it read the connection. A second `UseMikroOrm` for the same name
fails startup with `Duplicate provider: efkit/mikro-orm/manager/people`, and a
`UseRepository` that names a connection no `UseMikroOrm` registered fails
startup with `No UseMikroOrm registers the mikro-orm connection: people`.

`MikroOrmDatabase.key(name)` is the Effect key of a connection. The default
connection also provides the `MikroOrmDatabase` and `EntityManager` class
tokens. The ORM instance is available as `MikroOrmDatabase.orm`. Entities are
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

`UseRepository(entity, connection?)` imports the entity's repository module,
which registers the repository as a request-scoped provider under the token
`repositoryKey(entity, connection?)` returns; `connection` defaults to
`"default"`. Name the token once at module level and read it in a class method
with `serviceKey`. One token and one module exist per entity and connection, so
`@UseRepository(Person, "people")` pairs with `repositoryKey(Person, "people")`.
Pass the same entity reference to both. An invalid connection name fails at
decoration. The repository's type comes from the entity's `repository` option:
an entity without one gets `EntityRepository<Entity>`.

Put `UseRepository` on every module whose classes read the token. Any number of
modules can declare the same repository. A class reads the token only from a
module that declared it; otherwise startup fails with
`<Module> cannot access provider: <token>`. `UseRepository` grants the
repository only: reading the connection itself with `repository(entity)` or
`entityManager(name)` still needs the registering module in view.

```ts
import { Module, UseLayer, UseModule } from "@efkit/core";
import { UseMikroOrm, UseRepository } from "@efkit/mikro-orm";

// Registers the connection.
@Module()
@UseMikroOrm({ driver: SqliteDriver, dbName: "people.sqlite", entities: [Person] })
class PeopleDatabaseModule {}

// Declares the repository, so its classes read PersonRepository.
@Module()
@UseRepository(Person)
@UseLayer(Orders)
class OrdersModule {}

@Module()
@UseRepository(Person)
@UseLayer(Billing)
class BillingModule {}

@Module()
@UseModule(PeopleDatabaseModule)
@UseModule(OrdersModule)
@UseModule(BillingModule)
class AppModule {}
```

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
