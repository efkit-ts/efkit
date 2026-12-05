import "reflect-metadata";
import type { ApplicationHost } from "@efkit/app/host";
import type { Token } from "@efkit/core/contracts";
import type { QueryRunner } from "typeorm";
import { bootstrap } from "@efkit/app/host";
import { createToken, invoke, Module, serviceKey, UseLayer } from "@efkit/core";
import { EventBus, On, UseEvents } from "@efkit/events";
import { Effect } from "effect";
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

/** Runs a generator method with the application's context, where the connection keys are provided. */
function run<T>(app: ApplicationHost, work: () => Generator<unknown, T, unknown>) {
  return Effect.runPromise(app.provide(invoke(work)));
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
class Connections {}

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
class OperationRoot {}

describe("@efkit/typeorm", () => {
  it("injects one DataSource per name and keeps their data separate", async () => {
    const app = await bootstrap(Connections);
    try {
      const people = app.get(dataSource("people"));
      const audit = app.get(dataSource("audit"));
      expect(people).toBe(created.get("people"));
      expect(audit).toBe(created.get("audit"));
      expect(people).not.toBe(audit);
      expect(people.options.entities).toContain(PersonSchema);
      await run(app, () => app.get(People).save("people", "Ada"));
      expect(await run(app, () => app.get(People).names("people"))).toMatchObject([
        { name: "Ada" },
      ]);
      expect(await run(app, () => app.get(People).names("audit"))).toEqual([]);
      expect(await run(app, () => app.get(People).source("people"))).toBe(people);
    } finally {
      await app.shutdown();
    }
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
    class Reader {}
    const app = await bootstrap(Reader);
    try {
      expect(app.get(received)).toBe(created.get("people"));
    } finally {
      await app.shutdown();
    }
  });

  it("reads a named DataSource inside handler dispatch", async () => {
    const app = await bootstrap(Connections);
    try {
      const bus = app.get(EventBus);
      await run(app, () => app.get(People).save("people", "Ada"));
      await expect(Effect.runPromise(bus.dispatchEffect("people:names"))).resolves.toMatchObject([
        { name: "Ada" },
      ]);
    } finally {
      await app.shutdown();
    }
  });

  it("initializes an unopened DataSource and destroys only the ones it initialized", async () => {
    const hostOwned = source();
    await hostOwned.initialize();
    @Module()
    @UseTypeOrm(connection("efkit"))
    @UseTypeOrm(hostOwned, { name: "host" })
    class Owned {}
    const app = await bootstrap(Owned);
    const efkitOwned = created.get("efkit");
    try {
      expect(efkitOwned?.isInitialized).toBe(true);
      expect(app.get(dataSource("host"))).toBe(hostOwned);
    } finally {
      await app.shutdown();
    }
    expect(efkitOwned?.isInitialized).toBe(false);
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
    await expect(bootstrap(Broken)).rejects.toBe(failure);
    expect(created.get("people")?.isInitialized).toBe(false);
  });

  it("rejects duplicate names, unknown names and invalid names", async () => {
    @Module()
    @UseTypeOrm(connection("people"), { name: "people" })
    @UseTypeOrm(connection("people"), { name: "people" })
    class Duplicate {}
    await expect(bootstrap(Duplicate)).rejects.toThrow(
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
    await expect(bootstrap(Missing)).rejects.toThrow(
      "Missing provider: efkit/typeorm/connection/nope",
    );

    expect(() => UseTypeOrm(connection("people"), { name: "1bad" })).toThrow(
      new TypeError("Invalid typeorm connection name: 1bad"),
    );
  });

  it("resolves the repository shorthand from a name, a key or the default connection", async () => {
    const app = await bootstrap(Connections);
    try {
      const service = app.get(People);
      const people = app.get(dataSource("people")).getRepository(PersonSchema);
      const fallback = app.get(dataSource()).getRepository(PersonSchema);
      expect(await run(app, () => service.repository("people"))).toBe(people);
      expect(await run(app, () => service.fromKey())).toBe(people);
      const byDefault = await run(app, () => service.repository());
      expect(byDefault).toBe(fallback);
      expect(byDefault).not.toBe(people);
      await run(app, () => service.save("people", "Ada"));
      expect(await people.find()).toMatchObject([{ name: "Ada" }]);
      expect(await fallback.find()).toEqual([]);
      expect(await app.get(dataSource("audit")).getRepository(PersonSchema).find()).toEqual([]);
      await expect(run(app, () => service.repository("nope"))).rejects.toThrow(
        "efkit/typeorm/connection/nope",
      );
    } finally {
      await app.shutdown();
    }
  });

  it("resolves repositories of one operation over its own manager", async () => {
    const app = await bootstrap(OperationRoot);
    try {
      const bus = app.get(EventBus);
      await Effect.runPromise(bus.dispatchEffect("people:touch"));
      await Effect.runPromise(bus.dispatchEffect("people:touch"));
      const first = touched[0]!;
      const second = touched[1]!;
      expect(first.own.manager).toBe(first.manager);
      expect(first.nested.manager).toBe(first.manager);
      expect(second.own.manager).toBe(second.manager);
      expect(second.manager).not.toBe(first.manager);
      expect(released).toEqual([first.manager.queryRunner, second.manager.queryRunner]);
    } finally {
      await app.shutdown();
    }
  });
});
