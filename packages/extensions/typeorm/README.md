# @efkit/typeorm

[![npm](https://img.shields.io/npm/v/@efkit/typeorm/alpha)](https://www.npmjs.com/package/@efkit/typeorm)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/typeorm)

`UseTypeOrm` manages named TypeORM data sources: the host builds the
`DataSource`, Efkit owns its lifetime and injects it unchanged. Install
`typeorm` beside this package; the example uses its `sqljs` driver:

```ts
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { dataSource, repository, UseTypeOrm } from "@efkit/typeorm";
import { Effect } from "effect";
import { DataSource, EntitySchema } from "typeorm";

const Person = new EntitySchema({
  name: "Person",
  tableName: "person",
  columns: {
    id: { type: Number, primary: true, generated: true },
    name: { type: String },
  },
});

@Module()
@UseTypeOrm(function* () {
  return new DataSource({ type: "sqljs", entities: [Person], synchronize: true });
})
@UseTypeOrm(
  function* () {
    return new DataSource({ type: "sqljs", entities: [Person], synchronize: true });
  },
  { name: "audit" },
)
@UseLayer(People)
class DatabaseModule {}

class People {
  *rename(id: number, name: string) {
    // Shorthand for `(yield* dataSource()).getRepository(Person)`.
    const people = yield* repository(Person);
    yield* Effect.promise(() => people.update({ id }, { name }));
  }

  *createWithAudit(name: string) {
    // Plain TypeORM: the DataSource the factory returned.
    const audit = yield* dataSource("audit");
    yield* Effect.promise(() =>
      audit.transaction(async (manager) => {
        await manager.save(Person, { name });
        await record(manager, "created"); // pass the manager explicitly
      }),
    );
  }
}
```

`UseTypeOrm(options)` takes a `DataSource` or a generator that reads what it
needs and returns one. The generator runs when the connection is acquired.

## Ownership

Efkit initializes a `DataSource` that is not open yet and destroys, at
shutdown, the ones it initialized. A `DataSource` the host initialized before
startup stays the host's: Efkit injects it and leaves it open. A connection
that fails to initialize fails startup after the connections acquired before
it are destroyed.

## Names

`UseTypeOrm(options, { name })` selects the connection. The name defaults to
`"default"` and must match `^[A-Za-z][A-Za-z0-9_-]*$`; an invalid one throws at
decoration. `dataSource(name)` is the Effect key of that connection and
`module.get(dataSource(name))` in a lifecycle hook returns the `DataSource`. A duplicate name fails
startup with `Duplicate provider: efkit/typeorm/connection/<name>`.

## Reading a connection

`dataSource(name)` returns a `Context.Key`. Yield it in a `use` generator, in
a lifecycle hook, in a class method invoked from a hook, or in a handler
whose module can see the connection. Reading an unknown name fails with
`Missing provider` in a factory or a missing-service error in a handler.

## Repository shorthand

`repository(entity, connection?)` is `(yield* source).getRepository(entity)`.
`connection` is a connection name (read through `dataSource(name)`), a
connection key such as `dataSource("people")`, or `serviceKey(Token)` for an
application's own `DataSource` or `EntityManager` token; omitted, it is the
default `DataSource`. The shorthand registers nothing and returns exactly what
TypeORM's `getRepository` returns on that object. Never pass a bare class:
wrap an application token in `serviceKey(...)` so the compiler records and
binds the dependency.

## Managers and transactions

Managers and transactions are plain TypeORM: `dataSource.transaction(manager =>
...)` and `dataSource.createQueryRunner()` are the host's to call, and the
manager is passed explicitly to the services that join the transaction.
`@efkit/typeorm` registers no repository or manager tokens and adds no
transaction helper and no retry.

## reflect-metadata

The package never imports `typeorm` at runtime and never requires or
initializes `reflect-metadata`. The host initializes it at its own boundary
when its TypeORM entities need it, for example `import "reflect-metadata"` in
the application entrypoint or in the file that builds the `DataSource`.
