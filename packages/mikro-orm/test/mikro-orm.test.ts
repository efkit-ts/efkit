import type { ApplicationHookContext, ModuleClass, ModuleContext } from "@efkit/core/contracts";
import { createApplication } from "@efkit/app";
import {
  createToken,
  DIContainer,
  invoke,
  Module,
  OperationScope,
  serviceKey,
  UseLayer,
} from "@efkit/core";
import {
  EntityManager,
  EntityRepository,
  MikroORM,
  RequestContext,
  defineEntity,
  p,
} from "@mikro-orm/core";
import { SqliteDriver } from "@mikro-orm/sqlite";
import { Cause, Effect, Exit, Fiber } from "effect";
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

let execute: (module: ModuleContext) => Effect.Effect<void, unknown>;

class TestExecution {
  onApplicationExecute(module: ModuleContext) {
    return execute(module);
  }
}

function runApplication(root: ModuleClass, work: typeof execute) {
  execute = work;
  return Effect.runPromise(createApplication(root));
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
@UseMikroOrm(function* () {
  const settings = yield* serviceKey(Settings);
  configurations++;
  return { driver: SqliteDriver, entities: [User, Note], dbName: settings.database };
})
@UseRepository(User, UserRepository)
@UseRepository(Note, NoteRepository)
@UseLayer(Users)
class Root extends TestExecution {}

it("lazily configures SQLite and injects manager and entity-specific repository by serviceKey", async () => {
  expect(configurations).toBe(0);
  await runApplication(Root, (module) =>
    Effect.gen(function* () {
      expect(configurations).toBe(1);
      const orm = module.get(MikroORM);
      yield* Effect.promise(() => orm.schema.create());
      expect(() => module.get(EntityManager)).toThrow(/request lifetime/);
      expect(() => module.get(UserRepository)).toThrow(/request lifetime/);
      const container = module.get(DIContainer);
      const users = yield* container.resolve(UserRepository);
      const notes = yield* container.resolve(NoteRepository);
      expect(users).toBeInstanceOf(UserRepository);
      expect(notes).toBeInstanceOf(NoteRepository);
      expect(users).not.toBe(notes);
      yield* Effect.promise(() =>
        expect(orm.em.findAll(User)).rejects.toThrow(/global EntityManager/i),
      );
      expect(yield* invoke(() => module.get(Users).create("Ada"))).toBe("Ada");
      const names = yield* module
        .get(MikroOrmDatabase)
        .fork(async () => (await users.findAll()).map((user) => user.name));
      expect(names).toEqual(["Ada"]);
    }),
  );
});

it("shares one request-scoped manager across nested services of one operation", async () => {
  class Leaf {
    *manager() {
      return yield* serviceKey(EntityManager, this);
    }
  }
  class Middle {
    *managers(leaf: Leaf) {
      const own = yield* serviceKey(EntityManager, this);
      const deep = yield* invoke(() => leaf.manager());
      return [own, deep] as const;
    }
  }
  class Front {
    *managers(middle: Middle, leaf: Leaf) {
      const own = yield* serviceKey(EntityManager, this);
      const [mid, deep] = yield* invoke(() => middle.managers(leaf));
      return [own, mid, deep] as const;
    }
  }
  for (const service of [Leaf, Middle, Front]) {
    Object.defineProperty(service, Symbol.for("efkit:service-dependencies"), {
      value: Object.freeze({ dependencies: () => [EntityManager] }),
    });
  }
  @Module()
  @UseMikroOrm({ driver: SqliteDriver, entities: [User], dbName: ":memory:" })
  @UseLayer(Leaf)
  @UseLayer(Middle)
  @UseLayer(Front)
  class NestedRoot extends TestExecution {}
  await runApplication(NestedRoot, (module) =>
    Effect.gen(function* () {
      const [front, middle, leaf] = yield* invoke(() =>
        module.get(Front).managers(module.get(Middle), module.get(Leaf)),
      );
      expect(front).toBe(middle);
      expect(middle).toBe(leaf);
      expect(front).not.toBe(module.get(MikroORM).em);
    }),
  );
});

it("gives each operation its own manager and clears it when the operation ends", async () => {
  const managers: EntityManager[] = [];
  class Ghost {
    *write() {
      const manager = yield* serviceKey(EntityManager, this);
      manager.create(User, { name: "ghost" });
      managers.push(manager);
    }
  }
  Object.defineProperty(Ghost, Symbol.for("efkit:service-dependencies"), {
    value: Object.freeze({ dependencies: () => [EntityManager] }),
  });
  @Module()
  @UseMikroOrm({ driver: SqliteDriver, entities: [User], dbName: ":memory:" })
  @UseLayer(Ghost)
  class GhostRoot {
    *onStartupStart(_config: unknown, context: ApplicationHookContext) {
      const operations = context.get(OperationScope);
      yield* operations.run(invoke(() => context.get(Ghost).write()));
    }
    *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
      yield* invoke(() => context.get(Ghost).write());
      expect(managers).toHaveLength(2);
      expect(managers[1]).not.toBe(managers[0]);
      expect(managers[0]!.getUnitOfWork().getPersistStack().size).toBe(0);
      expect(managers[1]!.getUnitOfWork().getPersistStack().size).toBe(1);
    }
  }
  await Effect.runPromise(createApplication(GhostRoot));
});

it("isolates concurrent fork identity maps and discards unflushed changes", async () => {
  await runApplication(Root, (module) =>
    Effect.gen(function* () {
      yield* Effect.promise(() => module.get(MikroORM).schema.create());
      yield* invoke(() => module.get(Users).create("original"));
      const database = module.get(MikroOrmDatabase);
      const repository = yield* module.get(DIContainer).resolve(UserRepository);
      const firstLoaded = Promise.withResolvers<void>();
      const secondLoaded = Promise.withResolvers<void>();
      const first = yield* Effect.forkChild(
        database.fork(async () => {
          const user = await repository.findOneOrFail({ name: "original" });
          user.name = "changed";
          firstLoaded.resolve();
          await secondLoaded.promise;
          return user;
        }),
      );
      const second = yield* Effect.forkChild(
        database.fork(async () => {
          await firstLoaded.promise;
          const user = await repository.findOneOrFail({ name: "original" });
          expect(user.name).toBe("original");
          secondLoaded.resolve();
          return user;
        }),
      );
      const [a, b] = yield* Effect.all([Fiber.join(first), Fiber.join(second)]);
      expect(a).not.toBe(b);
      expect(a.name).toBe("changed");
      expect(b.name).toBe("original");
      expect(
        yield* database.fork(() => repository.findOneOrFail({ name: "original" })),
      ).toMatchObject({ name: "original" });
    }),
  );
});

it("commits successful work and rolls back flushed changes on failure", async () => {
  await runApplication(Root, (module) =>
    Effect.gen(function* () {
      yield* Effect.promise(() => module.get(MikroORM).schema.create());
      const database = module.get(MikroOrmDatabase);
      const repository = yield* module.get(DIContainer).resolve(UserRepository);
      const failure = new Error("rollback");
      yield* database.transaction((em) => em.create(User, { name: "committed" }));
      const exit = yield* Effect.exit(
        database.transaction(async (em) => {
          em.create(User, { name: "rolled-back" });
          await em.flush();
          throw failure;
        }),
      );
      expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(failure);
      expect(
        yield* database.fork(async () => (await repository.findAll()).map((user) => user.name)),
      ).toEqual(["committed"]);
    }),
  );
});

it("keeps a transaction independent of an enclosing MikroORM request context", async () => {
  await runApplication(Root, (module) =>
    Effect.gen(function* () {
      const orm = module.get(MikroORM);
      yield* Effect.promise(() => orm.schema.create());
      const database = module.get(MikroOrmDatabase);
      const context = yield* Effect.context<never>();
      yield* Effect.promise(() =>
        RequestContext.create(orm.em, () => {
          expect(RequestContext.getEntityManager()).toBeDefined();
          return Effect.runPromise(
            Effect.provide(
              database.transaction((em) => {
                expect(orm.em.getContext()).toBe(em);
                em.create(User, { name: "independent" });
              }),
              context,
            ),
          );
        }),
      );
      expect(yield* database.fork((em) => em.findAll(User))).toMatchObject([
        { name: "independent" },
      ]);
    }),
  );
});

it("preserves MikroORM nested transaction savepoints", async () => {
  await runApplication(Root, (module) =>
    Effect.gen(function* () {
      yield* Effect.promise(() => module.get(MikroORM).schema.create());
      const database = module.get(MikroOrmDatabase);
      const repository = yield* module.get(DIContainer).resolve(UserRepository);
      yield* database.transaction(async (em) => {
        em.create(User, { name: "outer" });
        await em.flush();
        await expect(
          em.transactional(async () => {
            em.create(User, { name: "inner" });
            await em.flush();
            throw new Error("inner rollback");
          }),
        ).rejects.toThrow("inner rollback");
      });
      expect(
        yield* database.fork(async () => (await repository.findAll()).map((user) => user.name)),
      ).toEqual(["outer"]);
    }),
  );
});

it("rejects Effect and generator callbacks instead of letting work escape its context", async () => {
  await runApplication(Root, (module) =>
    Effect.gen(function* () {
      yield* Effect.promise(() => module.get(MikroORM).schema.create());
      const database = module.get(MikroOrmDatabase);
      const forkExit = yield* Effect.exit(database.fork(() => Effect.succeed(1)));
      expect(Exit.isFailure(forkExit) && String(Cause.squash(forkExit.cause))).toContain(
        "not an Effect or generator",
      );
      const transactionExit = yield* Effect.exit(
        database.transaction(function* () {
          yield 1;
        }),
      );
      expect(
        Exit.isFailure(transactionExit) && String(Cause.squash(transactionExit.cause)),
      ).toContain("not an Effect or generator");
    }),
  );
});

it("preserves configuration failures and rejects shared global identity maps", async () => {
  const failure = new Error("configuration failed");
  @Module()
  @UseMikroOrm(function* () {
    throw failure;
  })
  class Broken {}
  await expect(Effect.runPromise(createApplication(Broken))).rejects.toBe(failure);

  @Module()
  @UseMikroOrm({
    driver: SqliteDriver,
    entities: [User],
    dbName: ":memory:",
    allowGlobalContext: true,
  })
  class Unsafe {}
  await expect(Effect.runPromise(createApplication(Unsafe))).rejects.toThrow("no global context");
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
  @UseMikroOrm(options)
  class Frozen extends TestExecution {}
  await runApplication(Frozen, (module) =>
    Effect.gen(function* () {
      yield* Effect.promise(() => module.get(MikroORM).schema.create());
      expect(yield* module.get(MikroOrmDatabase).fork((em) => em.findAll(User))).toEqual([]);
    }),
  );
});

it("rejects a repository class token that does not match the entity repository", async () => {
  class WrongRepository extends EntityRepository<User> {}
  const close = vi.spyOn(MikroORM.prototype, "close");
  @Module()
  @UseMikroOrm({ driver: SqliteDriver, entities: [User], dbName: ":memory:" })
  @UseRepository(User, WrongRepository)
  class Broken extends TestExecution {}
  try {
    await runApplication(Broken, (module) =>
      Effect.gen(function* () {
        const failed = yield* Effect.exit(module.get(DIContainer).resolve(WrongRepository));
        expect(Exit.isFailure(failed) && String(Cause.squash(failed.cause))).toContain(
          "does not match its service token",
        );
      }),
    );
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
    lifetime: "request",
    *use() {
      const repository = yield* serviceKey(token);
      return async () => (await repository.findAll()).map((user) => user.name);
    },
  })
  class SymbolRoot extends TestExecution {}
  await runApplication(SymbolRoot, (module) =>
    Effect.gen(function* () {
      yield* Effect.promise(() => module.get(MikroORM).schema.create());
      const database = module.get(MikroOrmDatabase);
      yield* database.transaction((em) => em.create(User, { name: "symbol" }));
      const readUsers = yield* module.get(DIContainer).resolve(read);
      expect(yield* database.fork(() => readUsers())).toEqual(["symbol"]);
    }),
  );
});

it("waits for interrupted transaction work before rolling back", async () => {
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  try {
    await runApplication(Root, (module) =>
      Effect.gen(function* () {
        yield* Effect.promise(() => module.get(MikroORM).schema.create());
        const database = module.get(MikroOrmDatabase);
        let settled = false;
        const running = yield* Effect.forkChild(
          database.transaction(async (em) => {
            em.create(User, { name: "cancelled" });
            await em.flush();
            started.resolve();
            await finish.promise;
          }),
        );
        yield* Effect.promise(() => started.promise);
        const interrupt = yield* Effect.forkChild(
          Fiber.interrupt(running).pipe(
            Effect.tap(() =>
              Effect.sync(() => {
                settled = true;
              }),
            ),
          ),
        );
        yield* Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)));
        const settledBeforeRelease = settled;
        finish.resolve();
        yield* Fiber.join(interrupt);
        expect(settledBeforeRelease).toBe(false);
        expect(Exit.isFailure(yield* Fiber.await(running))).toBe(true);
        expect(yield* database.fork((em) => em.findAll(User))).toEqual([]);
      }).pipe(Effect.ensuring(Effect.sync(() => finish.resolve()))),
    );
  } finally {
    finish.resolve();
  }
});

it("drains active work and closes the ORM exactly once during shutdown", async () => {
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const releaseExecute = Promise.withResolvers<void>();
  const ready = Promise.withResolvers<{
    database: MikroOrmDatabase;
    close: ReturnType<typeof vi.fn>;
  }>();
  const application = runApplication(Root, (module) =>
    Effect.gen(function* () {
      const orm = module.get(MikroORM);
      const close = vi.spyOn(orm, "close");
      const database = module.get(MikroOrmDatabase);
      yield* Effect.promise(() => orm.schema.create());
      ready.resolve({ database, close });
      yield* Effect.promise(() => releaseExecute.promise);
    }),
  );
  let running: Promise<User[]> | undefined;
  try {
    const { database, close } = await Promise.race([
      ready.promise,
      application.then(() => {
        throw new Error("Application completed before execute");
      }),
    ]);
    running = Effect.runPromise(
      database.fork(async (em) => {
        started.resolve();
        await finish.promise;
        return em.findAll(User);
      }),
    );
    await Promise.race([
      started.promise,
      running.then(() => {
        throw new Error("Work completed before starting");
      }),
    ]);
    releaseExecute.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(close).not.toHaveBeenCalled();
    await expect(Effect.runPromise(database.fork(() => 1))).rejects.toThrow("shutting down");
    finish.resolve();
    await expect(running).resolves.toEqual([]);
    await application;
    expect(close).toHaveBeenCalledTimes(1);
  } finally {
    finish.resolve();
    releaseExecute.resolve();
    await Promise.allSettled(running ? [running, application] : [application]);
  }
});
