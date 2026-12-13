---
title: Databases
description: Select a database integration and understand connection ownership.
---

Efkit provides named connections for MikroORM, Drizzle, and TypeORM. Each
integration needs its ORM and database driver alongside the Efkit package.
The module that consumes a connection must be able to see its provider.

The examples below register a `People` service whose generator method reads
the connection. A handler can inject `People` with `yield* serviceKey(People)`
and call `yield* people.list()`. A lifecycle hook can also invoke the method
in its module's context, as shown in the Drizzle example.

## MikroORM

`@efkit/mikro-orm` is the recommended database integration. It initializes and
closes named [MikroORM](https://mikro-orm.io/) instances, and scopes every
unit of work in MikroORM's isolated request context. Install `@mikro-orm/core`
and the driver for your database alongside the Efkit package; the examples use
`@mikro-orm/sqlite`. MikroORM's [own documentation](https://mikro-orm.io/docs/)
covers entities, mapping, queries, and migrations.

### Connections

`UseMikroOrm(options, { name })` registers one connection per name. The name
defaults to `"default"` and must match `^[A-Za-z][A-Za-z0-9_-]*$`. Each
connection acquires its own `MikroORM` instance when its provider is acquired
and closes it at shutdown. `MikroOrmDatabase.key(name)` is the Effect key of a
connection. The default connection also provides the `MikroOrmDatabase` and
`EntityManager` class tokens; its ORM instance is `MikroOrmDatabase.orm`. Pass
the name through this option, never through MikroORM's `contextName`.

With your `Person` entity defined, register a named SQLite connection and read
it from a service:

```ts
import { Module, UseLayer } from "@efkit/core";
import { MikroOrmDatabase, repository, UseMikroOrm } from "@efkit/mikro-orm";
import { SqliteDriver } from "@mikro-orm/sqlite";
import { Person } from "./person.js";

class People {
  *list() {
    const database = yield* MikroOrmDatabase.key("people");
    const people = yield* repository(Person, "people");
    return yield* database.fork(() => people.findAll());
  }
}

@Module()
@UseLayer(People)
@UseMikroOrm(
  { driver: SqliteDriver, dbName: "people.sqlite", entities: [Person] },
  { name: "people" },
)
class PeopleDatabaseModule {}
```

The connection's providers belong to the declaring module, so the modules that
import it read the connection. A second `UseMikroOrm` for the same name fails
startup with `Duplicate provider: efkit/mikro-orm/manager/people`. Entities are known to the
ORM through its own `entities` option; no Efkit registration adds them.

### The request-scoped manager

Each connection registers a request-scoped `EntityManager` automatically: one
fork per operation, acquired on the first read and cleared when the operation
ends. A handler and the services it calls, however deeply nested, resolve the
same fork, and separate operations get separate identity maps. Use it
directly:

```ts
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { UseMikroOrm } from "@efkit/mikro-orm";
import { EntityManager } from "@mikro-orm/core";
import { SqliteDriver } from "@mikro-orm/sqlite";
import { Effect } from "effect";
import { Person } from "./person.js";

class People {
  *load(name: string) {
    const manager = yield* serviceKey(EntityManager);
    const person = yield* Effect.promise(() => manager.findOneOrFail(Person, { name }));
    person.name = name;
    yield* Effect.promise(() => manager.flush());
    return person;
  }
}

@Module()
@UseLayer(People)
@UseMikroOrm({ driver: SqliteDriver, dbName: "people.sqlite", entities: [Person] })
class PeopleModule {}
```

`entityManager(name?)` and `repository(entity, manager?)` read the same fork:
`yield* entityManager("people")` is the named connection's fork, and
`yield* repository(Person, "people")` is its repository. For the default
connection they are the same object as `serviceKey(EntityManager)`.

### Scoped units of work

Inside `database.fork(work)` and `database.transaction(work)` callbacks the
request fork follows MikroORM's context, so the injected manager and its
repositories resolve to the callback's manager, including across Promise
continuations. Outside those callbacks, the fork is the operation's own;
MikroORM's global identity map stays disabled.

- `database.fork(work)` invokes a synchronous or Promise callback with a fresh
  `EntityManager`. Separate calls have separate identity maps. Unflushed
  changes are not persisted.
- `database.transaction(work)` begins a transaction on a fresh fork, flushes
  and commits on success, and rolls back on failure. The callback receives
  that transaction's manager.

The callback must finish all database work before it returns; do not retain
its manager or start detached work that outlives it. Effects and generators
are not callback results: compose the returned Effect in the caller's fiber
instead. Independent `fork` or `transaction` calls cannot start inside an
existing MikroORM transaction; for nested transactions use MikroORM's
`em.transactional` inside the callback.

MikroORM's Promise operations cannot be forcibly cancelled. Interruption waits
for the callback to settle; a transaction then rolls back before the Effect
finishes. Commit and rollback are uninterruptible once started. When database
release begins, it rejects new units of work, waits for admitted work, and
closes the ORM exactly once.

### Repository shorthands

`repository(entity, connection?)` reads an entity's repository from a
connection's request-scoped manager and registers nothing. The repository's
type comes from the entity's `repository` option: `yield* repository(Person)`
returns the configured repository class, and an entity without one gets
`EntityRepository<Entity>`.

`UseRepository(entity, connection?)` imports the entity's repository module,
which registers the repository as a request-scoped provider under the token
`repositoryKey(entity, connection?)` returns, so a class lists it as a
dependency. Name the token once at module level and read it in a class method
with `serviceKey`; `connection` defaults to `"default"`. Put `UseRepository` on
every module whose classes read the token: any number of modules can declare
the same repository, and a class reads it only from a module that declared it.
`UseRepository` grants the repository only. In this layout `OrdersModule` and
`BillingModule` declare the repository, and both see the connection through the
app module's shared import of `DatabaseModule`:

```ts
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { repositoryKey, UseRepository } from "@efkit/mikro-orm";
import { Effect } from "effect";
import { Person } from "./person.js";

const PersonRepository = repositoryKey(Person);

class Orders {
  *count(name: string) {
    const people = yield* serviceKey(PersonRepository);
    return yield* Effect.promise(() => people.count({ name }));
  }
}

@Module()
@UseRepository(Person)
@UseLayer(Orders)
class OrdersModule {}

@Module()
@UseRepository(Person)
@UseLayer(Billing)
class BillingModule {}

@Module()
@UseModule(DatabaseModule, { shared: true })
@UseModule(OrdersModule)
@UseModule(BillingModule)
class AppModule {}
```

The package uses MikroORM 7's schema-based entity definitions and does not
require `reflect-metadata`. Applications may use the entity-definition
mechanism supported by their chosen MikroORM packages.

See the [`@efkit/mikro-orm` reference](/api/mikro-orm/) and the
[MikroORM guide](https://github.com/efkit-ts/efkit/tree/main/packages/extensions/mikro-orm)
for the full API.

## Drizzle

`@efkit/drizzle` receives the host-created database and injects it unchanged.
When the options include `close`, Efkit calls it on shutdown. The
[Drizzle guide](https://github.com/efkit-ts/efkit/tree/main/packages/extensions/drizzle)
uses PGlite and shows a named connection. See the
[`@efkit/drizzle` reference](/api/drizzle/).

```ts
import type { ModuleContext } from "@efkit/core";
import { invoke, Module, UseLayer } from "@efkit/core";
import { drizzleDatabase, UseDrizzle } from "@efkit/drizzle";
import { PGlite } from "@electric-sql/pglite";
import { pgTable, serial, text } from "drizzle-orm/pg-core";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { Effect } from "effect";

const people = pgTable("people", {
  id: serial("id").primaryKey(),
  name: text("name"),
});
const PeopleDb = drizzleDatabase<PgliteDatabase>("people");

class People {
  *list() {
    const db = yield* PeopleDb;
    return yield* Effect.tryPromise(() => db.select().from(people));
  }
}

@Module()
@UseLayer(People)
@UseDrizzle(
  function* () {
    const client = new PGlite();
    return { database: drizzle(client), close: () => client.close() };
  },
  { name: "people" },
)
class PeopleDatabaseModule {
  *onApplicationExecute(module: ModuleContext) {
    const result = yield* invoke(() => module.get(People).list());
    console.log(result);
  }
}
```

Import `PeopleDatabaseModule` in the module that uses `People`. The example
assumes the table has been created; manage your schema with Drizzle's usual
migration tooling.

## TypeORM

`@efkit/typeorm` initializes and destroys data sources it opens. A data source
already initialized by the host remains the host's responsibility. The
[TypeORM guide](https://github.com/efkit-ts/efkit/tree/main/packages/extensions/typeorm)
uses `sql.js` and explains TypeORM's host-side `reflect-metadata` requirement.
Efkit itself does not require that dependency. See the
[`@efkit/typeorm` reference](/api/typeorm/).

Pass the data source configured by your host to the module:

```ts
import type { DataSource } from "typeorm";
import { Module, UseLayer } from "@efkit/core";
import { repository, UseTypeOrm } from "@efkit/typeorm";
import { Effect } from "effect";
import { Person } from "./person.js";

class People {
  *list() {
    const people = yield* repository(Person, "people");
    return yield* Effect.tryPromise(() => people.find());
  }
}

export function peopleDatabaseModule(source: DataSource) {
  @Module()
  @UseLayer(People)
  @UseTypeOrm(source, { name: "people" })
  class PeopleDatabaseModule {}

  return PeopleDatabaseModule;
}
```
