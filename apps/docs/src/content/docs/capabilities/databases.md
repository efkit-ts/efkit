---
title: Databases
description: Select a database integration and understand connection ownership.
---

Efkit provides named connections for Drizzle, MikroORM, and TypeORM. Each
integration needs its ORM and database driver alongside the Efkit package.
The module that consumes a connection must be able to see its provider.

The examples below register a `People` service whose generator method reads
the connection. A handler can inject `People` with `yield* serviceKey(People)`
and call `yield* people.list()`. A lifecycle hook can also invoke the method
in its module's context, as shown in the Drizzle example.

## Drizzle

`@efkit/drizzle` receives the host-created database and injects it unchanged.
When the options include `close`, Efkit calls it on shutdown. The
[Drizzle guide](https://github.com/efkit-ts/efkit/tree/main/packages/drizzle)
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

## MikroORM

`@efkit/mikro-orm` creates and closes named ORM instances. Use
`MikroOrmDatabase.fork` or `transaction` for an isolated unit of work. The
[MikroORM guide](https://github.com/efkit-ts/efkit/tree/main/packages/mikro-orm)
uses SQLite. See the [`@efkit/mikro-orm` reference](/api/mikro-orm/).

With your `Person` entity defined, register a named SQLite connection:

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

`fork` supplies an isolated unit of work. Use `database.transaction(...)`
when the operations must share a transaction.

## TypeORM

`@efkit/typeorm` initializes and destroys data sources it opens. A data source
already initialized by the host remains the host's responsibility. The
[TypeORM guide](https://github.com/efkit-ts/efkit/tree/main/packages/typeorm)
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
