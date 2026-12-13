import "reflect-metadata";
import type {
  ApplicationHookContext,
  ModuleClass,
  ModuleContext,
  Token,
} from "@efkit/core/contracts";
import type { QueryRunner } from "typeorm";
import { createApplication } from "@efkit/app";
import { createToken, invoke, Module, serviceKey, UseLayer } from "@efkit/core";
import { EventBus, On, UseEvents } from "@efkit/events";
import { Cause, Effect, Exit } from "effect";
import { DataSource, EntityManager, EntitySchema, Repository } from "typeorm";
import { describe, expect, it, vi } from "vitest";
import { dataSource, repository, UseTypeOrm } from "../src/index.js";

// TypeORM reads design-time metadata through reflect-metadata; the test host initializes it.

interface Person {
  id: number;
  name: string;
}

const PersonSchema = new EntitySchema<Person>({
  name: "Person",
  tableName: "person",
  columns: {
    id: { type: Number, primary: true, generated: true },
    name: { type: String },
  },
});

/** The `DataSource` each factory handed to Efkit, by connection name. */
const created = new Map<string, DataSource>();

function source() {
  return new DataSource({ type: "sqljs", entities: [PersonSchema], synchronize: true });
}

/** An options generator: the host builds the `DataSource` when Efkit acquires the connection. */
function connection(name: string) {
  return function* () {
    const built = source();
    created.set(name, built);
    return built;
  };
}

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

abstract class OperationManager extends EntityManager {}

/** Reads connections and repositories through the shorthands. */
class People {
  *source(name: string) {
    return yield* dataSource(name);
  }

  *repository(name?: string) {
    return yield* repository(PersonSchema, name);
  }

  *fromKey() {
    return yield* repository(PersonSchema, dataSource("people"));
  }

  *save(connection: string, name: string) {
    const persons = yield* repository(PersonSchema, connection);
    return yield* Effect.promise(() => persons.save({ name }));
  }

  *names(connection: string) {
    const persons = yield* repository(PersonSchema, connection);
    return yield* Effect.promise(() => persons.find());
  }
}

@On("people:names")
class ListPeople {
  *handle() {
    const people = yield* dataSource("people");
    return yield* Effect.promise(() => people.getRepository(PersonSchema).find());
  }
}

@Module()
@UseTypeOrm(connection("people"), { name: "people" })
@UseTypeOrm(connection("audit"), { name: "audit" })
@UseTypeOrm(connection("default"))
@UseLayer(People)
@UseEvents({ handlers: [ListPeople] })
class Connections extends TestExecution {}

/** A nested service that reads the operation's manager the way a compiled class does. */
class OperationPeople {
  *repository() {
    return yield* repository(PersonSchema, serviceKey(OperationManager, this));
  }
}
facts(OperationPeople, OperationManager);

interface TouchRead {
  readonly own: Repository<Person>;
  readonly nested: Repository<Person>;
  readonly manager: EntityManager;
}

/** What one dispatch read, and the query runners released at the end of each dispatch. */
const touched: TouchRead[] = [];
const released: (QueryRunner | undefined)[] = [];

@On("people:touch")
class Touch {
  *handle() {
    const manager = yield* serviceKey(OperationManager, this);
    const service = yield* serviceKey(OperationPeople, this);
    const own = yield* repository(PersonSchema, serviceKey(OperationManager, this));
    touched.push({ own, nested: yield* invoke(() => service.repository()), manager });
  }
}
facts(Touch, OperationManager, OperationPeople);

@Module()
@UseTypeOrm(connection("people"), { name: "people" })
@UseLayer({
  token: OperationManager,
  lifetime: "request",
  *use() {
    return (yield* dataSource("people")).createQueryRunner().manager;
  },
  dispose: (manager: EntityManager) => {
    released.push(manager.queryRunner);
    return manager.queryRunner?.release();
  },
})
@UseLayer(OperationPeople)
@UseEvents({ handlers: [Touch] })
class OperationRoot extends TestExecution {
  *onStartupStart(_config: unknown, context: ApplicationHookContext) {
    const bus = context.get(EventBus);
    // Startup hooks have no ambient operation, so each dispatch is its own operation.
    yield* bus.dispatchEffect("people:touch");
    yield* bus.dispatchEffect("people:touch");
  }
}

describe("@efkit/typeorm", () => {
  it("injects one DataSource per name and keeps their data separate", async () => {
    await runApplication(Connections, (module) =>
      Effect.gen(function* () {
        const people = module.get(dataSource("people"));
        const audit = module.get(dataSource("audit"));
        expect(people).toBe(created.get("people"));
        expect(audit).toBe(created.get("audit"));
        expect(people).not.toBe(audit);
        expect(people.options.entities).toContain(PersonSchema);
        yield* invoke(() => module.get(People).save("people", "Ada"));
        expect(yield* invoke(() => module.get(People).names("people"))).toMatchObject([
          { name: "Ada" },
        ]);
        expect(yield* invoke(() => module.get(People).names("audit"))).toEqual([]);
        expect(yield* invoke(() => module.get(People).source("people"))).toBe(people);
      }),
    );
  });

  it("hands the same DataSource to a factory provider that reads the key", async () => {
    const received = createToken<DataSource>("received");
    @Module()
    @UseTypeOrm(connection("people"), { name: "people" })
    @UseLayer({
      token: received,
      *use() {
        return yield* dataSource("people");
      },
    })
    class Reader extends TestExecution {}
    await runApplication(Reader, (module) =>
      Effect.sync(() => {
        expect(module.get(received)).toBe(created.get("people"));
      }),
    );
  });

  it("reads a named DataSource inside handler dispatch", async () => {
    await runApplication(Connections, (module) =>
      Effect.gen(function* () {
        const bus = module.get(EventBus);
        yield* invoke(() => module.get(People).save("people", "Ada"));
        expect(yield* bus.dispatchEffect("people:names")).toMatchObject([{ name: "Ada" }]);
      }),
    );
  });

  it("initializes an unopened DataSource and destroys only the ones it initialized", async () => {
    const hostOwned = source();
    await hostOwned.initialize();
    @Module()
    @UseTypeOrm(connection("efkit"))
    @UseTypeOrm(hostOwned, { name: "host" })
    class Owned extends TestExecution {}
    await runApplication(Owned, (module) =>
      Effect.sync(() => {
        expect(created.get("efkit")?.isInitialized).toBe(true);
        expect(module.get(dataSource("host"))).toBe(hostOwned);
      }),
    );
    expect(created.get("efkit")?.isInitialized).toBe(false);
    expect(hostOwned.isInitialized).toBe(true);
    await hostOwned.destroy();
  });

  it("destroys the earlier connection when a later one fails to initialize", async () => {
    const broken = source();
    const failure = new Error("initialize failed");
    vi.spyOn(broken, "initialize").mockRejectedValue(failure);
    @Module()
    @UseTypeOrm(connection("people"), { name: "people" })
    @UseTypeOrm(
      function* () {
        return broken;
      },
      { name: "audit" },
    )
    class Broken {}
    await expect(Effect.runPromise(createApplication(Broken))).rejects.toBe(failure);
    expect(created.get("people")?.isInitialized).toBe(false);
  });

  it("rejects duplicate names, unknown names and invalid names", async () => {
    @Module()
    @UseTypeOrm(connection("people"), { name: "people" })
    @UseTypeOrm(connection("people"), { name: "people" })
    class Duplicate {}
    await expect(Effect.runPromise(createApplication(Duplicate))).rejects.toThrow(
      "Duplicate provider: efkit/typeorm/connection/people",
    );

    @Module()
    @UseLayer({
      token: createToken<DataSource>("received"),
      *use() {
        return yield* dataSource("nope");
      },
    })
    class Missing {}
    await expect(Effect.runPromise(createApplication(Missing))).rejects.toThrow(
      "Missing provider: efkit/typeorm/connection/nope",
    );

    expect(() => UseTypeOrm(connection("people"), { name: "1bad" })).toThrow(
      new TypeError("Invalid typeorm connection name: 1bad"),
    );
  });

  it("resolves the repository shorthand from a name, a key or the default connection", async () => {
    await runApplication(Connections, (module) =>
      Effect.gen(function* () {
        const service = module.get(People);
        const people = module.get(dataSource("people")).getRepository(PersonSchema);
        const fallback = module.get(dataSource()).getRepository(PersonSchema);
        expect(yield* invoke(() => service.repository("people"))).toBe(people);
        expect(yield* invoke(() => service.fromKey())).toBe(people);
        const byDefault = yield* invoke(() => service.repository());
        expect(byDefault).toBe(fallback);
        expect(byDefault).not.toBe(people);
        yield* invoke(() => service.save("people", "Ada"));
        expect(yield* Effect.promise(() => people.find())).toMatchObject([{ name: "Ada" }]);
        expect(yield* Effect.promise(() => fallback.find())).toEqual([]);
        expect(
          yield* Effect.promise(() =>
            module.get(dataSource("audit")).getRepository(PersonSchema).find(),
          ),
        ).toEqual([]);
        const exit = yield* Effect.exit(invoke(() => service.repository("nope")));
        expect(Exit.isFailure(exit) && String(Cause.squash(exit.cause))).toContain(
          "efkit/typeorm/connection/nope",
        );
      }),
    );
  });

  it("resolves repositories of one operation over its own manager", async () => {
    await runApplication(OperationRoot, () =>
      Effect.gen(function* () {
        const first = touched[0]!;
        const second = touched[1]!;
        expect(first.own.manager).toBe(first.manager);
        expect(first.nested.manager).toBe(first.manager);
        expect(second.own.manager).toBe(second.manager);
        expect(second.manager).not.toBe(first.manager);
        expect(released).toEqual([first.manager.queryRunner, second.manager.queryRunner]);
      }),
    );
  });
});
