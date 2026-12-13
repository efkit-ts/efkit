import type {
  ApplicationHookContext,
  ModuleClass,
  ModuleContext,
  Token,
} from "@efkit/core/contracts";
import { createApplication } from "@efkit/app";
import { DIContainer, invoke, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { EventBus, On, UseEvents } from "@efkit/events";
import { EntityManager, EntityRepository, MikroORM, defineEntity, p } from "@mikro-orm/core";
import { SqliteDriver } from "@mikro-orm/sqlite";
import { Cause, Effect, Exit } from "effect";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  entityManager,
  MikroOrmDatabase,
  repository,
  repositoryKey,
  UseMikroOrm,
  UseRepository,
} from "../src/index.js";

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

  /** How the request-scoped managers of the connections behave inside and outside units of work. */
  *managerBehaviour() {
    const people = yield* entityManager("people");
    const audit = yield* entityManager("audit");
    const fallback = yield* entityManager();
    const database = yield* MikroOrmDatabase.key("people");
    const contexts: unknown[] = [];
    expect(people.getContext()).toBe(people);
    yield* database.fork(async () => {
      const first = people.getContext();
      expect(first).not.toBe(people);
      await Promise.resolve();
      expect(people.getContext()).toBe(first);
      expect(audit.getContext()).toBe(audit);
      contexts.push(first);
    });
    yield* database.fork(() => {
      contexts.push(people.getContext());
      expect(audit.getContext()).toBe(audit);
    });
    yield* database.transaction((em) => {
      expect(people.getContext()).toBe(em);
      expect(audit.getContext()).toBe(audit);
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
class Connections extends TestExecution {}

function openedConnections(work: typeof execute) {
  return runApplication(Connections, (module) =>
    Effect.gen(function* () {
      for (const name of ["people", "audit"]) {
        yield* Effect.promise(() => module.get(MikroOrmDatabase.key(name)).orm.schema.create());
      }
      yield* Effect.promise(() => module.get(MikroOrmDatabase).orm.schema.create());
      yield* work(module);
    }),
  );
}

describe("named MikroORM connections", () => {
  it("registers one database per name and keeps their data separate", async () => {
    await openedConnections((module) =>
      Effect.gen(function* () {
        const people = module.get(MikroOrmDatabase.key("people"));
        const audit = module.get(MikroOrmDatabase.key("audit"));
        const fallback = module.get(MikroOrmDatabase);
        expect(people.name).toBe("people");
        expect(audit.name).toBe("audit");
        expect(fallback.name).toBe("default");
        yield* people.transaction((em) => em.create(Person, { name: "Ada" }));
        expect(yield* audit.fork((em) => em.findAll(Note))).toEqual([]);
        expect(yield* fallback.fork((em) => em.findAll(Person))).toEqual([]);
        expect(yield* people.fork((em) => em.findAll(Person))).toMatchObject([{ name: "Ada" }]);
      }),
    );
  });

  it("resolves the repository shorthand from the named manager and the default from the class token", async () => {
    await openedConnections((module) =>
      Effect.gen(function* () {
        const service = module.get(People);
        const first = yield* invoke(() => service.peopleRepository());
        expect(yield* invoke(() => service.peopleRepository())).toBe(first);
        // The repository belongs to the named connection's request-scoped fork, not the
        // context-aware global manager.
        const named = module.get(MikroOrmDatabase.key("people"));
        expect(first.getEntityManager()).not.toBe(named.orm.em);
        // The default connection resolves through the class token to its own fork.
        const fallback = yield* invoke(() => service.defaultRepository());
        expect(fallback.getEntityManager()).not.toBe(first.getEntityManager());
        const { persons, notes } = yield* invoke(() => service.typed());
        expect(persons).toBeInstanceOf(PersonRepository);
        expect(notes).toBeInstanceOf(EntityRepository);
      }),
    );
  });

  it("keeps a failed people transaction from touching the audit connection", async () => {
    const failure = new Error("fail after the audit write");
    await openedConnections((module) =>
      Effect.gen(function* () {
        const exit = yield* Effect.exit(invoke(() => module.get(People).isolate(failure)));
        expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(failure);
        const people = module.get(MikroOrmDatabase.key("people"));
        const audit = module.get(MikroOrmDatabase.key("audit"));
        expect(yield* people.fork((em) => em.count(Person))).toBe(0);
        expect(yield* audit.fork((em) => em.findAll(Note))).toMatchObject([
          { title: "person created" },
        ]);
      }),
    );
  });

  it("joins a repository read by a nested service to the caller's MikroORM transaction", async () => {
    await openedConnections((module) =>
      Effect.gen(function* () {
        const service = module.get(People);
        const database = module.get(MikroOrmDatabase.key("people"));
        const context = yield* Effect.context<never>();
        yield* database.transaction(async (em) => {
          expect(
            await Effect.runPromise(
              Effect.provide(
                invoke(() => service.repositoryContext()),
                context,
              ),
            ),
          ).toBe(em);
        });
      }),
    );
  });

  it("reads a named repository inside handler dispatch", async () => {
    await openedConnections((module) =>
      Effect.gen(function* () {
        const bus = module.get(EventBus);
        yield* module
          .get(MikroOrmDatabase.key("people"))
          .transaction((em) => em.create(Person, { name: "Ada" }));
        expect(yield* bus.dispatchEffect("people:count")).toBe(1);
        expect(yield* bus.dispatchEffect("audit:count")).toBe(0);
      }),
    );
  });

  it("rejects duplicate names, unknown names, contextName and invalid names", async () => {
    @Module()
    @UseMikroOrm(peopleOptions, { name: "people" })
    @UseMikroOrm(peopleOptions, { name: "people" })
    class Duplicate {}
    await expect(Effect.runPromise(createApplication(Duplicate))).rejects.toThrow(
      "Duplicate provider: efkit/mikro-orm/manager/people",
    );

    @Module()
    @UseMikroOrm({ ...peopleOptions, contextName: "people" }, { name: "people" })
    class Renamed {}
    await expect(Effect.runPromise(createApplication(Renamed))).rejects.toThrow(
      "Use the UseMikroOrm name option instead of contextName",
    );

    expect(() => UseMikroOrm(peopleOptions, { name: "1bad" })).toThrow(
      new TypeError("Invalid mikro-orm connection name: 1bad"),
    );

    await openedConnections(() =>
      Effect.gen(function* () {
        const manager = yield* Effect.exit(
          invoke(function* () {
            return yield* entityManager("nope");
          }),
        );
        expect(Exit.isFailure(manager) && String(Cause.squash(manager.cause))).toContain(
          "efkit/mikro-orm/connection/nope",
        );
        const repo = yield* Effect.exit(
          invoke(function* () {
            return yield* repository(Person, "nope");
          }),
        );
        expect(Exit.isFailure(repo) && String(Cause.squash(repo.cause))).toContain(
          "efkit/mikro-orm/connection/nope",
        );
      }),
    );
  });

  it("closes the first connection when a later one fails to initialize", async () => {
    const close = vi.spyOn(MikroORM.prototype, "close");
    @Module()
    @UseMikroOrm(peopleOptions, { name: "people" })
    @UseMikroOrm({ ...auditOptions, entities: [] }, { name: "audit" })
    class Broken {}
    try {
      await expect(Effect.runPromise(createApplication(Broken))).rejects.toThrow(
        "No entities found",
      );
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      close.mockRestore();
    }
  });

  it("gives each connection its own context-aware manager and no shared forks", async () => {
    await openedConnections((module) =>
      Effect.gen(function* () {
        const { people, audit, fallback, contexts } = yield* invoke(() =>
          module.get(People).managerBehaviour(),
        );
        // Each shorthand resolves the connection's request-scoped fork, not the global manager.
        expect(people).not.toBe(module.get(MikroOrmDatabase.key("people")).orm.em);
        expect(audit).not.toBe(module.get(MikroOrmDatabase.key("audit")).orm.em);
        expect(people).not.toBe(audit);
        expect(fallback).toBe(yield* module.get(DIContainer).resolve(EntityManager));
        expect(contexts).toHaveLength(2);
        expect(contexts[0]).not.toBe(contexts[1]);
        expect(contexts).not.toContain(people);
      }),
    );
  });
});

const persons = repositoryKey(Person);

@Module()
@UseMikroOrm(peopleOptions)
class PeopleDatabase {
  *onStartupStart(module: ModuleContext) {
    yield* Effect.promise(() => module.get(MikroOrmDatabase).orm.schema.create());
  }
}

class Orders {
  *add(name: string) {
    const people = yield* serviceKey(persons, this);
    people.create({ name });
    return yield* Effect.promise(() => people.getEntityManager().flush());
  }

  *count() {
    const people = yield* serviceKey(persons, this);
    return yield* Effect.promise(() => people.count());
  }
}
facts(Orders, persons);

class Billing {
  *count() {
    const people = yield* serviceKey(persons, this);
    return yield* Effect.promise(() => people.count());
  }
}
facts(Billing, persons);

/** Reads the repository from a module that imports a declarer without declaring it. */
class Reader {
  *count() {
    const people = yield* serviceKey(persons, this);
    return yield* Effect.promise(() => people.count());
  }
}
facts(Reader, persons);

describe("repository modules", () => {
  it("registers one repository per entity and connection under repositoryKey", async () => {
    const named = repositoryKey(Person, "people");
    expect(named).toBe(repositoryKey(Person, "people"));
    expect(named).not.toBe(persons);
    @Module()
    @UseMikroOrm(peopleOptions, { name: "people" })
    @UseMikroOrm(peopleOptions)
    @UseRepository(Person, "people")
    @UseRepository(Person)
    class Both extends TestExecution {}
    await runApplication(Both, (module) =>
      Effect.gen(function* () {
        for (const database of [
          module.get(MikroOrmDatabase.key("people")),
          module.get(MikroOrmDatabase),
        ]) {
          yield* Effect.promise(() => database.orm.schema.create());
        }
        const container = module.get(DIContainer);
        const people = yield* container.resolve(named);
        const fallback = yield* container.resolve(persons);
        expect(people).toBeInstanceOf(PersonRepository);
        expect(people.getEntityManager()).toBe(yield* entityManager("people"));
        expect(fallback.getEntityManager()).toBe(yield* container.resolve(EntityManager));
        people.create({ name: "Ada" });
        yield* Effect.promise(() => people.getEntityManager().flush());
        expect(yield* Effect.promise(() => people.count())).toBe(1);
        expect(yield* Effect.promise(() => fallback.count())).toBe(0);
      }),
    );
  });

  it("rejects an invalid connection name at decoration and an unregistered connection at startup", async () => {
    expect(() => UseRepository(Person, "1bad")).toThrow(
      new TypeError("Invalid mikro-orm connection name: 1bad"),
    );
    @Module()
    @UseRepository(Person, "nope")
    class Unregistered {}
    await expect(Effect.runPromise(createApplication(Unregistered))).rejects.toThrow(
      "No UseMikroOrm registers the mikro-orm connection: nope",
    );
  });

  it("lets every module that declares a repository read it, and nothing else", async () => {
    @Module()
    @UseRepository(Person)
    @UseLayer(Orders)
    class Ordering {
      onApplicationExecute(module: ModuleContext) {
        // A declarer sees the repository, not the connection.
        expect(() => module.get(MikroOrmDatabase.key("default"))).toThrow(/cannot access provider/);
      }
    }

    @Module()
    @UseRepository(Person)
    @UseLayer(Billing)
    class Invoicing {}

    @Module()
    @UseModule(PeopleDatabase)
    @UseModule(Ordering)
    @UseModule(Invoicing)
    class Declarers extends TestExecution {}
    await runApplication(Declarers, (module) =>
      Effect.gen(function* () {
        yield* invoke(() => module.get(Orders).add("Ada"));
        expect(yield* invoke(() => module.get(Orders).count())).toBe(1);
        expect(yield* invoke(() => module.get(Billing).count())).toBe(1);
      }),
    );

    @Module()
    @UseModule(PeopleDatabase)
    @UseModule(Ordering)
    @UseLayer(Reader)
    class Borrower {}
    await expect(Effect.runPromise(createApplication(Borrower))).rejects.toThrow(
      "Borrower cannot access provider: Symbol(efkit/mikro-orm/repository/default/Person)",
    );
  });

  it("shows a connection to the registering module and its importers only", async () => {
    const seen: Record<string, unknown> = {};
    /** Records whether its own module resolves the default connection. */
    const seeing = (label: string) =>
      class {
        onApplicationExecute(module: ModuleContext) {
          try {
            seen[label] = module.get(MikroOrmDatabase.key("default")).name;
          } catch (error) {
            seen[label] = String(error);
          }
        }
      };
    @Module()
    class Child extends seeing("child") {}
    @Module()
    class Stranger extends seeing("stranger") {}
    @Module()
    @UseMikroOrm(peopleOptions)
    @UseModule(Child)
    class Registrant extends seeing("registrant") {}
    @Module()
    @UseModule(Registrant)
    class Importer extends seeing("importer") {}
    @Module()
    @UseModule(Registrant)
    @UseModule(Importer)
    @UseModule(Child)
    @UseModule(Stranger)
    class Composed {}
    await Effect.runPromise(createApplication(Composed));
    const denied = "cannot access provider: efkit/mikro-orm/connection/default";
    expect(seen).toEqual({
      registrant: "default",
      importer: "default",
      child: expect.stringContaining(denied),
      stranger: expect.stringContaining(denied),
    });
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
class OperationRoot extends TestExecution {
  *onStartupStart(_config: unknown, context: ApplicationHookContext) {
    const bus = context.get(EventBus);
    yield* Effect.promise(() => context.get(MikroOrmDatabase).orm.schema.create());
    // Each top-level dispatch is one operation; startup hooks have none, so the two
    // dispatches run in separate operations.
    yield* bus.dispatchEffect("operation:share");
    yield* bus.dispatchEffect("operation:share");
    yield* bus.dispatchEffect("operation:repository");
    yield* bus.dispatchEffect("operation:repository");
  }
}

describe("one fork per operation", () => {
  it("shares the operation fork across a handler and nested services and rolls back their writes", async () => {
    await runApplication(OperationRoot, (module) =>
      Effect.gen(function* () {
        const first = operations[0]!;
        const second = operations[1]!;
        expect(first.nested.every((manager) => manager === first.own)).toBe(true);
        expect(second.nested.every((manager) => manager === second.own)).toBe(true);
        expect(second.own).not.toBe(first.own);
        expect(first.same).toBe(true);
        expect(second.same).toBe(true);
        expect(yield* module.get(MikroOrmDatabase).fork((em) => em.count(Person))).toBe(0);
      }),
    );
  });

  it("resolves a repository shorthand over the operation fork", async () => {
    await runApplication(OperationRoot, () =>
      Effect.gen(function* () {
        const first = repositories[0]!;
        const second = repositories[1]!;
        expect(first.own).toBe(first.fork.getRepository(Person));
        expect(first.nested).toBe(first.own);
        expect(second.own).toBe(second.fork.getRepository(Person));
        expect(second.own).not.toBe(first.own);
      }),
    );
  });
});
