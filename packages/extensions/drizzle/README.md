# @efkit/drizzle

[![npm](https://img.shields.io/npm/v/@efkit/drizzle/alpha)](https://www.npmjs.com/package/@efkit/drizzle)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/drizzle)

Named Drizzle connections. The host builds the Drizzle database with the
driver of its choice; Efkit acquires it at startup, injects it as-is and
closes the driver client at shutdown. Install `drizzle-orm` and its driver
alongside this package. The example uses `drizzle-orm/pglite` with
`@electric-sql/pglite`:

```ts
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { drizzleDatabase, UseDrizzle } from "@efkit/drizzle";
import { On, UseEvents } from "@efkit/events";
import { PGlite } from "@electric-sql/pglite";
import { pgTable, serial, text } from "drizzle-orm/pg-core";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { Effect } from "effect";

const people = pgTable("person", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
});
const PeopleDb = drizzleDatabase<PgliteDatabase>("people");

class Settings {
  readonly dataDir = "memory://";
}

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

@On("person:create")
class CreatePerson {
  *handle() {
    const people = yield* serviceKey(People);
    yield* people.create("Ada");
  }
}

@Module()
@UseLayer(Settings)
@UseDrizzle(
  function* () {
    const client = new PGlite((yield* serviceKey(Settings)).dataDir);
    return { database: drizzle(client), close: () => client.close() };
  },
  { name: "people" },
)
@UseLayer(People)
@UseEvents({ handlers: [CreatePerson] })
class PeopleModule {}
```

`UseDrizzle` also accepts an options object directly. A generator runs once
while the connection's provider is acquired, not when the decorator is
evaluated, and may read owner-visible services with `yield*`. Use
`@efkit/compiler` for class-method `serviceKey` wiring.

## Options

- `database`: the Drizzle database, the result of the host's `drizzle(client)`
  call. Efkit injects it unchanged.
- `close`: closes the driver client. Efkit awaits it once, at shutdown. Omit it
  when the host keeps the client open.

A generator that throws fails startup after closing the connections acquired
before it. A `close` that rejects or throws fails shutdown with that error.

## Connections

`UseDrizzle(options, { name })` registers one connection per name. The name
defaults to `"default"` and must match `^[A-Za-z][A-Za-z0-9_-]*$`; an invalid
name throws when the decorator is applied.

`drizzleDatabase<Db>(name)` is the Effect key of a connection, and
`drizzleDatabase<Db>()` is the key of the default connection. `Db` is the
database type the host declares, such as `PgliteDatabase`; the package does not
load `drizzle-orm`, so the type is not checked at runtime.
`module.get(drizzleDatabase<Db>(name))` in a lifecycle hook is the exact database the factory
returned.

A duplicate or unknown name fails startup with the key id, for example
`Duplicate provider: efkit/drizzle/connection/people` and
`Missing provider: efkit/drizzle/connection/people`.

## Reading a connection

`yield* PeopleDb` and `yield* drizzleDatabase<Db>("people")` read a connection.
Both need the Effect context of a module that can see the connection: a `use`
factory, a lifecycle hook, or handler dispatch,
which runs a handler in its module's context. A service method reads the
connection the same way when it runs inside one of those, as `people.create`
does in the example.

```ts
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { createToken, Module, UseLayer } from "@efkit/core";

const PeopleDatabase = createToken<PgliteDatabase>("people-database");

@Module()
@UseLayer({
  token: PeopleDatabase,
  *use() {
    return yield* drizzleDatabase<PgliteDatabase>("people");
  },
})
class DatabaseModule {}
```

## Queries and transactions

Queries and transactions are plain Drizzle on the database the factory
returned. `db.transaction((tx) => ...)` is Drizzle's own transaction: pass `tx`
to every service that joins it.
