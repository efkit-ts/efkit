# @efkit/mikro-orm

Scoped MikroORM initialization, isolated units of work and repository injection.
Install `@mikro-orm/core` and the MikroORM driver for your database alongside
this package. The example uses `@mikro-orm/sqlite`:

```ts
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { MikroOrmDatabase, UseMikroOrm, UseRepository } from "@efkit/mikro-orm";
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
    const people = yield* serviceKey(PersonRepository);
    const manager = yield* serviceKey(EntityManager);
    return yield* database.transaction(async () => {
      const person = people.create({ name });
      await manager.flush();
      return person.id;
    });
  }

  *list() {
    const database = yield* serviceKey(MikroOrmDatabase);
    const people = yield* serviceKey(PersonRepository);
    return yield* database.fork(() => people.findAll());
  }
}

@Module()
@UseLayer(DatabaseSettings)
@UseMikroOrm(function* () {
  const settings = yield* serviceKey(DatabaseSettings);
  return { driver: SqliteDriver, dbName: settings.path, entities: [Person] };
})
@UseRepository(Person, PersonRepository)
@UseLayer(People)
class PeopleModule {}
```

`UseMikroOrm` also accepts a configuration object directly. A generator runs
once while the `MikroOrmDatabase` provider is acquired, not when the decorator is
evaluated, and may read owner-visible services with `yield*`.
The ORM, `EntityManager` and `MikroOrmDatabase` are application-scoped services.
Use `@efkit/compiler` for class-method `serviceKey` wiring.

`UseRepository(entity, token)` registers the entity's MikroORM repository as a
normal provider. A class token must be the repository class configured on the
entity; an incompatible class fails bootstrap. Alternatively, a typed symbol
such as `createToken<EntityRepository<Person>>("people")` works when another
provider's `use` generator reads it with `yield* serviceKey(token)`. Generic
type arguments do not create runtime tokens: use a distinct class or symbol
per entity.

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
