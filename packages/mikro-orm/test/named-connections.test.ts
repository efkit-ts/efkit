import type { ApplicationHost } from "@efkit/app/host";
import type { Token } from "@efkit/core/contracts";
import { bootstrap } from "@efkit/app/host";
import { invoke, Module, serviceKey, UseLayer } from "@efkit/core";
import { EventBus, On, UseEvents } from "@efkit/events";
import {
  EntityManager,
  EntityRepository,
  MikroORM,
  ValidationError,
  defineEntity,
  p,
} from "@mikro-orm/core";
import { SqliteDriver } from "@mikro-orm/sqlite";
import { Effect } from "effect";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { entityManager, MikroOrmDatabase, repository, UseMikroOrm } from "../src/index.js";

class PersonRepository extends EntityRepository<Person> {}
const personSchema = defineEntity({
  name: "Person",
  properties: { id: p.integer().primary(), name: p.string() },
  repository: () => PersonRepository,
});
class Person extends personSchema.class {}
personSchema.setClass(Person);
const noteSchema = defineEntity({
  name: "Note",
  properties: { id: p.integer().primary(), title: p.string() },
});
class Note extends noteSchema.class {}
noteSchema.setClass(Note);

const peopleOptions = { driver: SqliteDriver, dbName: ":memory:", entities: [Person] };
const auditOptions = { driver: SqliteDriver, dbName: ":memory:", entities: [Note] };

/** The `serviceKey` fact the compiler emits for a class and its tokens. */
function facts(target: object, ...tokens: readonly Token[]) {
  Object.defineProperty(target, Symbol.for("efkit:service-dependencies"), {
    value: Object.freeze({ dependencies: () => tokens }),
  });
}

/** Runs a generator method with the application's context, where the connection keys are provided. */
function run<T>(app: ApplicationHost, work: () => Generator<unknown, T, unknown>) {
  return Effect.runPromise(app.provide(invoke(work)));
}

/** A service that reads named connections through the shorthands. */
class People {
  *peopleRepository() {
    return yield* repository(Person, "people");
  }

  *auditRepository() {
    return yield* repository(Note, "audit");
  }

  *defaultRepository() {
    return yield* repository(Person);
  }

  *typed() {
    const persons = yield* repository(Person, "people");
    const notes = yield* repository(Note, "audit");
    expectTypeOf(persons).toEqualTypeOf<PersonRepository>();
    expectTypeOf(notes).toEqualTypeOf<EntityRepository<Note>>();
    return { persons, notes };
  }

  /** The `EntityManager` a repository resolves to, read from inside the caller's unit of work. */
  *repositoryContext() {
    const persons = yield* repository(Person, "people");
    return persons.getEntityManager().getContext();
  }

  *isolate(failure: Error) {
    const people = yield* MikroOrmDatabase.key("people");
    const audit = yield* MikroOrmDatabase.key("audit");
    const persons = yield* repository(Person, "people");
    const ledger = audit.orm.em.fork();
    return yield* people.transaction(async () => {
      persons.create({ name: "Ada" });
      await persons.getEntityManager().flush();
      await ledger.transactional(async (tx) => {
        tx.create(Note, { title: "person created" });
        await tx.flush();
      });
      throw failure;
    });
  }

  /** How the context-aware managers of the connections behave inside and outside units of work. */
  *managerBehaviour() {
    const people = yield* entityManager("people");
    const audit = yield* entityManager("audit");
    const fallback = yield* entityManager();
    const database = yield* MikroOrmDatabase.key("people");
    const contexts: unknown[] = [];
    expect(() => people.getContext()).toThrow(ValidationError);
    yield* database.fork(async () => {
      const first = people.getContext();
      expect(first).not.toBe(people);
      await Promise.resolve();
      expect(people.getContext()).toBe(first);
      expect(() => audit.getContext()).toThrow(ValidationError);
      contexts.push(first);
    });
    yield* database.fork(() => {
      contexts.push(people.getContext());
      expect(() => audit.getContext()).toThrow(ValidationError);
    });
    yield* database.transaction((em) => {
      expect(people.getContext()).toBe(em);
      expect(() => audit.getContext()).toThrow(ValidationError);
    });
    return { people, audit, fallback, contexts };
  }
}

@On("people:count")
class CountPeople {
  *handle() {
    const database = yield* MikroOrmDatabase.key("people");
    const persons = yield* repository(Person, "people");
    return yield* database.fork(() => persons.count());
  }
}

@On("audit:count")
class CountAudit {
  *handle() {
    const database = yield* MikroOrmDatabase.key("audit");
    const notes = yield* repository(Note, "audit");
    return yield* database.fork(() => notes.count());
  }
}

@Module()
@UseMikroOrm(peopleOptions, { name: "people" })
@UseMikroOrm(auditOptions, { name: "audit" })
@UseMikroOrm(peopleOptions)
@UseLayer(People)
@UseEvents({ handlers: [CountPeople, CountAudit] })
class Connections {}

async function openedConnections() {
  const app = await bootstrap(Connections);
  for (const name of ["people", "audit"]) {
    await app.get(MikroOrmDatabase.key(name)).orm.schema.create();
  }
  await app.get(MikroORM).schema.create();
  return app;
}

describe("named MikroORM connections", () => {
  it("registers one database per name and keeps their data separate", async () => {
    const app = await openedConnections();
    try {
      const people = app.get(MikroOrmDatabase.key("people"));
      const audit = app.get(MikroOrmDatabase.key("audit"));
      const fallback = app.get(MikroOrmDatabase);
      expect(people.name).toBe("people");
      expect(audit.name).toBe("audit");
      expect(fallback.name).toBe("default");
      await Effect.runPromise(people.transaction((em) => em.create(Person, { name: "Ada" })));
      expect(await Effect.runPromise(audit.fork((em) => em.findAll(Note)))).toEqual([]);
      expect(await Effect.runPromise(fallback.fork((em) => em.findAll(Person)))).toEqual([]);
      expect(await Effect.runPromise(people.fork((em) => em.findAll(Person)))).toMatchObject([
        { name: "Ada" },
      ]);
    } finally {
      await app.shutdown();
    }
  });

  it("resolves the repository shorthand from the named manager and the default from the class token", async () => {
    const app = await openedConnections();
    try {
      const service = app.get(People);
      const first = await run(app, () => service.peopleRepository());
      expect(first).toBe(app.get(MikroOrmDatabase.key("people")).orm.em.getRepository(Person));
      expect(await run(app, () => service.peopleRepository())).toBe(first);
      expect(await run(app, () => service.defaultRepository())).toBe(
        app.get(EntityManager).getRepository(Person),
      );
      const { persons, notes } = await run(app, () => service.typed());
      expect(persons).toBeInstanceOf(PersonRepository);
      expect(notes).toBeInstanceOf(EntityRepository);
    } finally {
      await app.shutdown();
    }
  });

  it("keeps a failed people transaction from touching the audit connection", async () => {
    const app = await openedConnections();
    const failure = new Error("fail after the audit write");
    try {
      await expect(run(app, () => app.get(People).isolate(failure))).rejects.toBe(failure);
      const people = app.get(MikroOrmDatabase.key("people"));
      const audit = app.get(MikroOrmDatabase.key("audit"));
      expect(await Effect.runPromise(people.fork((em) => em.count(Person)))).toBe(0);
      expect(await Effect.runPromise(audit.fork((em) => em.findAll(Note)))).toMatchObject([
        { title: "person created" },
      ]);
    } finally {
      await app.shutdown();
    }
  });

  it("joins a repository read by a nested service to the caller's MikroORM transaction", async () => {
    const app = await openedConnections();
    const service = app.get(People);
    try {
      await Effect.runPromise(
        app.get(MikroOrmDatabase.key("people")).transaction(async (em) => {
          expect(await run(app, () => service.repositoryContext())).toBe(em);
        }),
      );
    } finally {
      await app.shutdown();
    }
  });

  it("reads a named repository inside handler dispatch", async () => {
    const app = await openedConnections();
    try {
      const bus = app.get(EventBus);
      await Effect.runPromise(
        app
          .get(MikroOrmDatabase.key("people"))
          .transaction((em) => em.create(Person, { name: "Ada" })),
      );
      await expect(Effect.runPromise(bus.dispatchEffect("people:count"))).resolves.toBe(1);
      await expect(Effect.runPromise(bus.dispatchEffect("audit:count"))).resolves.toBe(0);
    } finally {
      await app.shutdown();
    }
  });

  it("rejects duplicate names, unknown names, contextName and invalid names", async () => {
    @Module()
    @UseMikroOrm(peopleOptions, { name: "people" })
    @UseMikroOrm(peopleOptions, { name: "people" })
    class Duplicate {}
    await expect(bootstrap(Duplicate)).rejects.toThrow(
      "Duplicate provider: efkit/mikro-orm/connection/people",
    );

    @Module()
    @UseMikroOrm({ ...peopleOptions, contextName: "people" }, { name: "people" })
    class Renamed {}
    await expect(bootstrap(Renamed)).rejects.toThrow(
      "Use the UseMikroOrm name option instead of contextName",
    );

    expect(() => UseMikroOrm(peopleOptions, { name: "1bad" })).toThrow(
      new TypeError("Invalid mikro-orm connection name: 1bad"),
    );

    const app = await openedConnections();
    try {
      await expect(
        run(app, function* () {
          return yield* entityManager("nope");
        }),
      ).rejects.toThrow("efkit/mikro-orm/connection/nope");
      await expect(
        run(app, function* () {
          return yield* repository(Person, "nope");
        }),
      ).rejects.toThrow("efkit/mikro-orm/connection/nope");
    } finally {
      await app.shutdown();
    }
  });

  it("closes the first connection when a later one fails to initialize", async () => {
    const close = vi.spyOn(MikroORM.prototype, "close");
    const failure = new Error("second connection failed");
    @Module()
    @UseMikroOrm(peopleOptions, { name: "people" })
    @UseMikroOrm(
      function* () {
        throw failure;
      },
      { name: "audit" },
    )
    class Broken {}
    try {
      await expect(bootstrap(Broken)).rejects.toBe(failure);
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      close.mockRestore();
    }
  });

  it("gives each connection its own context-aware manager and no shared forks", async () => {
    const app = await openedConnections();
    try {
      const { people, audit, fallback, contexts } = await run(app, () =>
        app.get(People).managerBehaviour(),
      );
      expect(people).toBe(app.get(MikroOrmDatabase.key("people")).orm.em);
      expect(audit).toBe(app.get(MikroOrmDatabase.key("audit")).orm.em);
      expect(people).not.toBe(audit);
      expect(fallback).toBe(app.get(EntityManager));
      expect(contexts).toHaveLength(2);
      expect(contexts[0]).not.toBe(contexts[1]);
      expect(contexts).not.toContain(people);
    } finally {
      await app.shutdown();
    }
  });
});

abstract class OperationEntityManager extends EntityManager {}

/** One request-scoped fork per operation: every service of the operation shares it. */
const operationFork = {
  token: OperationEntityManager,
  lifetime: "request",
  *use() {
    return (yield* serviceKey(EntityManager)).fork();
  },
  dispose: (manager: EntityManager) => manager.clear(),
} as const;

class Inner {
  *fork() {
    return yield* serviceKey(OperationEntityManager, this);
  }

  *load(name: string) {
    const manager = yield* serviceKey(OperationEntityManager, this);
    return yield* Effect.promise(() => manager.findOneOrFail(Person, { name }));
  }

  *write(name: string) {
    const manager = yield* serviceKey(OperationEntityManager, this);
    manager.create(Person, { name });
    return yield* Effect.promise(() => manager.flush());
  }

  *repository() {
    return yield* repository(Person, serviceKey(OperationEntityManager, this));
  }
}
facts(Inner, OperationEntityManager);

class Middle {
  *fork() {
    const manager = yield* serviceKey(OperationEntityManager, this);
    const inner = yield* serviceKey(Inner, this);
    return [manager, yield* invoke(() => inner.fork())] as const;
  }

  *load(name: string) {
    const inner = yield* serviceKey(Inner, this);
    return yield* invoke(() => inner.load(name));
  }

  *write(name: string) {
    const manager = yield* serviceKey(OperationEntityManager, this);
    manager.create(Person, { name });
    yield* Effect.promise(() => manager.flush());
    const inner = yield* serviceKey(Inner, this);
    yield* invoke(() => inner.write(`${name}:inner`));
    return manager;
  }

  *repository() {
    const inner = yield* serviceKey(Inner, this);
    return yield* invoke(() => inner.repository());
  }
}
facts(Middle, OperationEntityManager, Inner);

const operations: {
  readonly own: EntityManager;
  readonly nested: readonly EntityManager[];
  readonly same: boolean;
}[] = [];

@On("operation:share")
class ShareFork {
  *handle() {
    const own = yield* serviceKey(OperationEntityManager, this);
    const middle = yield* serviceKey(Middle, this);
    const nested = yield* invoke(() => middle.fork());
    yield* Effect.promise(() => own.begin());
    own.create(Person, { name: "handler" });
    yield* Effect.promise(() => own.flush());
    yield* invoke(() => middle.write("middle"));
    const loaded = yield* invoke(() => middle.load("handler"));
    const stored = yield* Effect.promise(() => own.findOne(Person, { name: "handler" }));
    yield* Effect.promise(() => own.rollback());
    operations.push({ own, nested, same: loaded === stored });
  }
}
facts(ShareFork, OperationEntityManager, Middle);

const repositories: {
  readonly fork: EntityManager;
  readonly own: unknown;
  readonly nested: unknown;
}[] = [];

@On("operation:repository")
class ShareRepository {
  *handle() {
    const fork = yield* serviceKey(OperationEntityManager, this);
    const middle = yield* serviceKey(Middle, this);
    const own = yield* repository(Person, serviceKey(OperationEntityManager, this));
    const nested = yield* invoke(() => middle.repository());
    repositories.push({ fork, own, nested });
  }
}
facts(ShareRepository, OperationEntityManager, Middle);

@Module()
@UseMikroOrm(peopleOptions)
@UseLayer(operationFork)
@UseLayer(Inner)
@UseLayer(Middle)
@UseEvents({ handlers: [ShareFork, ShareRepository] })
class OperationRoot {}

describe("one fork per operation", () => {
  it("shares the operation fork across a handler and nested services and rolls back their writes", async () => {
    const app = await bootstrap(OperationRoot);
    try {
      const bus = app.get(EventBus);
      await app.get(MikroORM).schema.create();
      await Effect.runPromise(bus.dispatchEffect("operation:share"));
      await Effect.runPromise(bus.dispatchEffect("operation:share"));
      const first = operations[0]!;
      const second = operations[1]!;
      expect(first.nested.every((manager) => manager === first.own)).toBe(true);
      expect(second.nested.every((manager) => manager === second.own)).toBe(true);
      expect(second.own).not.toBe(first.own);
      expect(first.same).toBe(true);
      expect(second.same).toBe(true);
      expect(
        await Effect.runPromise(app.get(MikroOrmDatabase).fork((em) => em.count(Person))),
      ).toBe(0);
      await expect(run(app, () => app.get(Inner).fork())).rejects.toThrow(
        "needs an active operation",
      );
    } finally {
      await app.shutdown();
    }
  });

  it("resolves a repository shorthand over the operation fork", async () => {
    const app = await bootstrap(OperationRoot);
    try {
      const bus = app.get(EventBus);
      await app.get(MikroORM).schema.create();
      await Effect.runPromise(bus.dispatchEffect("operation:repository"));
      await Effect.runPromise(bus.dispatchEffect("operation:repository"));
      const first = repositories[0]!;
      const second = repositories[1]!;
      expect(first.own).toBe(first.fork.getRepository(Person));
      expect(first.nested).toBe(first.own);
      expect(second.own).toBe(second.fork.getRepository(Person));
      expect(second.own).not.toBe(first.own);
    } finally {
      await app.shutdown();
    }
  });
});
