import { bootstrap } from "@efkit/app/host";
import { createToken, invoke, Module, serviceKey, UseLayer } from "@efkit/core";
import {
  EntityManager,
  EntityRepository,
  MikroORM,
  RequestContext,
  defineEntity,
  p,
} from "@mikro-orm/core";
import { SqliteDriver } from "@mikro-orm/sqlite";
import { Effect, Exit } from "effect";
import { expect, it, vi } from "vitest";
import { MikroOrmDatabase, UseMikroOrm, UseRepository } from "../src/index.js";

class UserRepository extends EntityRepository<User> {}
class NoteRepository extends EntityRepository<Note> {}

const userSchema = defineEntity({
  name: "User",
  properties: { id: p.integer().primary(), name: p.string() },
  repository: () => UserRepository,
});
class User extends userSchema.class {}
userSchema.setClass(User);

const noteSchema = defineEntity({
  name: "Note",
  properties: { id: p.integer().primary(), title: p.string() },
  repository: () => NoteRepository,
});
class Note extends noteSchema.class {}
noteSchema.setClass(Note);

// @ts-expect-error Entity-specific repository tokens cannot be interchanged.
UseRepository(User, NoteRepository);

class Settings {
  readonly database = ":memory:";
}

class Users {
  *create(name: string) {
    const database = yield* serviceKey(MikroOrmDatabase, this);
    const repository = yield* serviceKey(UserRepository, this);
    const manager = yield* serviceKey(EntityManager, this);
    return yield* database.transaction(async (em) => {
      expect(manager.getContext()).toBe(em);
      repository.create({ name });
      await Promise.resolve();
      expect(repository.getEntityManager().getContext()).toBe(em);
      return name;
    });
  }
}
Object.defineProperty(Users, Symbol.for("efkit:service-dependencies"), {
  value: Object.freeze({ dependencies: () => [MikroOrmDatabase, UserRepository, EntityManager] }),
});

let configurations = 0;
@Module()
@UseLayer(Settings)
@UseMikroOrm({
  inject: [Settings],
  useFactory: (settings) => {
    configurations++;
    return { driver: SqliteDriver, entities: [User, Note], dbName: settings.database };
  },
})
@UseRepository(User, UserRepository)
@UseRepository(Note, NoteRepository)
@UseLayer(Users)
class Root {}

it("lazily configures SQLite and injects manager and entity-specific repository by serviceKey", async () => {
  expect(configurations).toBe(0);
  const app = await bootstrap(Root);
  try {
    expect(configurations).toBe(1);
    const orm = app.get(MikroORM);
    await orm.schema.create();
    expect(app.get(EntityManager)).toBe(orm.em);
    expect(app.get(UserRepository)).toBeInstanceOf(UserRepository);
    expect(app.get(NoteRepository)).toBeInstanceOf(NoteRepository);
    expect(app.get(UserRepository)).not.toBe(app.get(NoteRepository));
    await expect(orm.em.findAll(User)).rejects.toThrow(/global EntityManager/i);
    expect(await Effect.runPromise(invoke(() => app.get(Users).create("Ada")))).toBe("Ada");
    const names = await Effect.runPromise(
      app
        .get(MikroOrmDatabase)
        .fork(async () => (await app.get(UserRepository).findAll()).map((user) => user.name)),
    );
    expect(names).toEqual(["Ada"]);
  } finally {
    await app.shutdown();
  }
});

it("isolates concurrent fork identity maps and discards unflushed changes", async () => {
  const app = await bootstrap(Root);
  try {
    await app.get(MikroORM).schema.create();
    await Effect.runPromise(invoke(() => app.get(Users).create("original")));
    const database = app.get(MikroOrmDatabase);
    const repository = app.get(UserRepository);
    const firstLoaded = Promise.withResolvers<void>();
    const secondLoaded = Promise.withResolvers<void>();
    const first = Effect.runPromise(
      database.fork(async () => {
        const user = await repository.findOneOrFail({ name: "original" });
        user.name = "changed";
        firstLoaded.resolve();
        await secondLoaded.promise;
        return user;
      }),
    );
    const second = Effect.runPromise(
      database.fork(async () => {
        await firstLoaded.promise;
        const user = await repository.findOneOrFail({ name: "original" });
        expect(user.name).toBe("original");
        secondLoaded.resolve();
        return user;
      }),
    );
    const [a, b] = await Promise.all([first, second]);
    expect(a).not.toBe(b);
    expect(a.name).toBe("changed");
    expect(b.name).toBe("original");
    expect(
      await Effect.runPromise(database.fork(() => repository.findOneOrFail({ name: "original" }))),
    ).toMatchObject({ name: "original" });
  } finally {
    await app.shutdown();
  }
});

it("commits successful work and rolls back flushed changes on failure", async () => {
  const app = await bootstrap(Root);
  try {
    await app.get(MikroORM).schema.create();
    const database = app.get(MikroOrmDatabase);
    const repository = app.get(UserRepository);
    const failure = new Error("rollback");
    await Effect.runPromise(database.transaction((em) => em.create(User, { name: "committed" })));
    await expect(
      Effect.runPromise(
        database.transaction(async (em) => {
          em.create(User, { name: "rolled-back" });
          await em.flush();
          throw failure;
        }),
      ),
    ).rejects.toBe(failure);
    expect(
      await Effect.runPromise(
        database.fork(async () => (await repository.findAll()).map((user) => user.name)),
      ),
    ).toEqual(["committed"]);
  } finally {
    await app.shutdown();
  }
});

it("keeps a transaction independent of an enclosing MikroORM request context", async () => {
  const app = await bootstrap(Root);
  try {
    const orm = app.get(MikroORM);
    await orm.schema.create();
    const database = app.get(MikroOrmDatabase);
    const repository = app.get(UserRepository);
    await RequestContext.create(orm.em, () =>
      Effect.runPromise(
        database.transaction((em) => {
          expect(orm.em.getContext()).toBe(em);
          repository.create({ name: "independent" });
        }),
      ),
    );
    expect(await Effect.runPromise(database.fork((em) => em.findAll(User)))).toMatchObject([
      { name: "independent" },
    ]);
  } finally {
    await app.shutdown();
  }
});

it("preserves MikroORM nested transaction savepoints", async () => {
  const app = await bootstrap(Root);
  try {
    await app.get(MikroORM).schema.create();
    const database = app.get(MikroOrmDatabase);
    const repository = app.get(UserRepository);
    await Effect.runPromise(
      database.transaction(async (em) => {
        repository.create({ name: "outer" });
        await em.flush();
        await expect(
          em.transactional(async () => {
            repository.create({ name: "inner" });
            await repository.getEntityManager().flush();
            throw new Error("inner rollback");
          }),
        ).rejects.toThrow("inner rollback");
      }),
    );
    expect(
      await Effect.runPromise(
        database.fork(async () => (await repository.findAll()).map((user) => user.name)),
      ),
    ).toEqual(["outer"]);
  } finally {
    await app.shutdown();
  }
});

it("rejects Effect and generator callbacks instead of letting work escape its context", async () => {
  const app = await bootstrap(Root);
  try {
    await app.get(MikroORM).schema.create();
    const database = app.get(MikroOrmDatabase);
    await expect(Effect.runPromise(database.fork(() => Effect.succeed(1)))).rejects.toThrow(
      "not an Effect or generator",
    );
    await expect(
      Effect.runPromise(
        database.transaction(function* () {
          yield 1;
        }),
      ),
    ).rejects.toThrow("not an Effect or generator");
  } finally {
    await app.shutdown();
  }
});

it("preserves configuration failures and rejects shared global identity maps", async () => {
  const failure = new Error("configuration failed");
  @Module()
  @UseMikroOrm({
    useFactory: () => {
      throw failure;
    },
  })
  class Broken {}
  await expect(bootstrap(Broken)).rejects.toBe(failure);

  @Module()
  @UseMikroOrm({
    driver: SqliteDriver,
    entities: [User],
    dbName: ":memory:",
    allowGlobalContext: true,
  })
  class Unsafe {}
  await expect(bootstrap(Unsafe)).rejects.toThrow("no global context");
});

it("accepts frozen lazy options without mutating MikroORM configuration objects", async () => {
  const discovery = {};
  const extensions: [] = [];
  Object.freeze(discovery);
  Object.freeze(extensions);
  const options = Object.freeze({
    driver: SqliteDriver,
    entities: [User],
    dbName: ":memory:",
    discovery,
    extensions,
  });
  @Module()
  @UseMikroOrm({ useFactory: () => options })
  class Frozen {}
  const app = await bootstrap(Frozen);
  try {
    await app.get(MikroORM).schema.create();
    expect(
      await Effect.runPromise(app.get(MikroOrmDatabase).fork((em) => em.findAll(User))),
    ).toEqual([]);
  } finally {
    await app.shutdown();
  }
});

it("rejects a repository class token that does not match the entity repository", async () => {
  class WrongRepository extends EntityRepository<User> {}
  const close = vi.spyOn(MikroORM.prototype, "close");
  @Module()
  @UseMikroOrm({ driver: SqliteDriver, entities: [User], dbName: ":memory:" })
  @UseRepository(User, WrongRepository)
  class Broken {}
  try {
    await expect(bootstrap(Broken)).rejects.toThrow("does not match its service token");
    expect(close).toHaveBeenCalledTimes(1);
  } finally {
    close.mockRestore();
  }
});

it("supports typed symbol repository injection in factory providers", async () => {
  const token = createToken<EntityRepository<User>>("users");
  const read = createToken<() => Promise<string[]>>("read-users");
  @Module()
  @UseMikroOrm({ driver: SqliteDriver, entities: [User], dbName: ":memory:" })
  @UseRepository(User, token)
  @UseLayer({
    token: read,
    *use() {
      const repository = yield* serviceKey(token);
      return async () => (await repository.findAll()).map((user) => user.name);
    },
  })
  class SymbolRoot {}
  const app = await bootstrap(SymbolRoot);
  try {
    await app.get(MikroORM).schema.create();
    const database = app.get(MikroOrmDatabase);
    await Effect.runPromise(database.transaction((em) => em.create(User, { name: "symbol" })));
    expect(await Effect.runPromise(database.fork(() => app.get(read)()))).toEqual(["symbol"]);
  } finally {
    await app.shutdown();
  }
});

it("waits for interrupted transaction work before rolling back", async () => {
  const app = await bootstrap(Root);
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  try {
    await app.get(MikroORM).schema.create();
    const database = app.get(MikroOrmDatabase);
    const controller = new AbortController();
    let settled = false;
    const running = Effect.runPromiseExit(
      database.transaction(async (em) => {
        em.create(User, { name: "cancelled" });
        await em.flush();
        started.resolve();
        await finish.promise;
      }),
      { signal: controller.signal },
    ).then((exit) => {
      settled = true;
      return exit;
    });
    await started.promise;
    controller.abort();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(settled).toBe(false);
    finish.resolve();
    expect(Exit.isFailure(await running)).toBe(true);
    expect(await Effect.runPromise(database.fork((em) => em.findAll(User)))).toEqual([]);
  } finally {
    finish.resolve();
    await app.shutdown();
  }
});

it("drains active work and closes the ORM exactly once during shutdown", async () => {
  const app = await bootstrap(Root);
  const orm = app.get(MikroORM);
  const close = vi.spyOn(orm, "close");
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const database = app.get(MikroOrmDatabase);
  try {
    await orm.schema.create();
    const running = Effect.runPromise(
      database.fork(async (em) => {
        started.resolve();
        await finish.promise;
        return em.findAll(User);
      }),
    );
    await started.promise;
    const shutdown = app.shutdown();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(close).not.toHaveBeenCalled();
    await expect(Effect.runPromise(database.fork(() => 1))).rejects.toThrow("shutting down");
    finish.resolve();
    await expect(running).resolves.toEqual([]);
    await shutdown;
    await app.shutdown();
    expect(close).toHaveBeenCalledTimes(1);
  } finally {
    finish.resolve();
    await app.shutdown();
  }
});
