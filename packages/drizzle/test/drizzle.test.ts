import type { ApplicationHost } from "@efkit/app/host";
import type { Token } from "@efkit/core/contracts";
import type { Mock } from "vitest";
import { bootstrap } from "@efkit/app/host";
import { createToken, invoke, Module, serviceKey, UseLayer } from "@efkit/core";
import { EventBus, On, UseEvents } from "@efkit/events";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { pgTable, serial, text } from "drizzle-orm/pg-core";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { Effect } from "effect";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { drizzleDatabase, type DrizzleOptions, UseDrizzle } from "../src/index.js";

const persons = pgTable("person", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
});

const PeopleDb = drizzleDatabase<PgliteDatabase>("people");

/** What the host opened: a client, the Drizzle database over it and the `close` Efkit runs. */
interface Opened {
  readonly client: PGlite;
  readonly database: PgliteDatabase;
  readonly close: Mock<() => Promise<void>>;
}

const opened = new Map<string, Opened>();

/** The host's part: the Drizzle database over its client and the `close` that shuts the client. */
function hostConnection(client: PGlite, name: string): DrizzleOptions<unknown> {
  const close = vi.fn(() => client.close());
  const database = drizzle(client);
  opened.set(name, { client, database, close });
  return { database, close };
}

/** A host factory that opens its own client. */
function connection(name: string) {
  return function* () {
    return hostConnection(new PGlite(), name);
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

async function names(database: PgliteDatabase) {
  return (await database.select().from(persons)).map((person) => person.name);
}

class Settings {
  readonly dataDir = "memory://";
}

const PeopleDatabase = createToken<PgliteDatabase>("people-database");

/** A factory provider that reads the people connection key on demand. */
const peopleDatabase = {
  token: PeopleDatabase,
  *use() {
    return yield* PeopleDb;
  },
} as const;

/** A service that reads the connection key the way an application does. */
class People {
  *create(name: string) {
    const database = yield* PeopleDb;
    yield* Effect.promise(() =>
      database.transaction(async (tx) => {
        await tx.insert(persons).values({ name });
      }),
    );
  }

  *list() {
    const database = yield* PeopleDb;
    return yield* Effect.promise(() => names(database));
  }
}

@On("people:create")
class CreatePerson {
  *handle() {
    const people = yield* serviceKey(People, this);
    yield* people.create("Ada");
  }
}
facts(CreatePerson, People);

@On("people:list")
class ListPeople {
  *handle() {
    const database = yield* drizzleDatabase<PgliteDatabase>("people");
    return yield* Effect.promise(() => names(database));
  }
}

@Module()
@UseLayer(Settings)
@UseDrizzle(
  function* () {
    const client = new PGlite((yield* serviceKey(Settings)).dataDir);
    return hostConnection(client, "people");
  },
  { name: "people" },
)
@UseDrizzle(connection("audit"), { name: "audit" })
@UseLayer(peopleDatabase)
@UseLayer(People)
@UseEvents({ handlers: [CreatePerson, ListPeople] })
class Connections {}

async function started() {
  const app = await bootstrap(Connections);
  for (const name of ["people", "audit"]) {
    await app
      .get(drizzleDatabase<PgliteDatabase>(name))
      .execute(sql`create table person (id serial primary key, name text not null)`);
  }
  return app;
}

// Each test starts two PGlite instances, which compile WebAssembly: slow on a loaded runner.
vi.setConfig({ testTimeout: 30_000 });

describe("named Drizzle connections", () => {
  it("registers one database per name and keeps their data separate", async () => {
    const app = await started();
    try {
      const people = app.get(drizzleDatabase<PgliteDatabase>("people"));
      const audit = app.get(drizzleDatabase<PgliteDatabase>("audit"));
      expect(people).toBe(opened.get("people")?.database);
      expect(audit).toBe(opened.get("audit")?.database);
      expect(people).not.toBe(audit);
      await people.insert(persons).values({ name: "Ada" });
      expect(await names(audit)).toEqual([]);
      expect(await names(people)).toEqual(["Ada"]);
    } finally {
      await app.shutdown();
    }
  });

  it("gives a factory provider and a service method the database the factory returned", async () => {
    const app = await started();
    try {
      const database = app.get(PeopleDb);
      expectTypeOf(database).toEqualTypeOf<PgliteDatabase>();
      expect(database).toBe(opened.get("people")?.database);
      expect(app.get(PeopleDatabase)).toBe(database);
      await run(app, () => app.get(People).create("Grace"));
      expect(await run(app, () => app.get(People).list())).toEqual(["Grace"]);
    } finally {
      await app.shutdown();
    }
  });

  it("reads a named database inside handler dispatch", async () => {
    const app = await started();
    try {
      const bus = app.get(EventBus);
      await Effect.runPromise(bus.dispatchEffect("people:create"));
      await Effect.runPromise(bus.dispatchEffect("people:create"));
      await expect(Effect.runPromise(bus.dispatchEffect("people:list"))).resolves.toEqual([
        "Ada",
        "Ada",
      ]);
    } finally {
      await app.shutdown();
    }
  });

  it("closes each client once at shutdown", async () => {
    const app = await started();
    await app.shutdown();
    await app.shutdown();
    for (const name of ["people", "audit"]) {
      const { client, close } = opened.get(name)!;
      expect(close).toHaveBeenCalledTimes(1);
      expect(client.closed).toBe(true);
    }
  });

  it("fails shutdown with the error a close rejects with", async () => {
    const failure = new Error("close failed");
    @Module()
    @UseDrizzle({ database: {}, close: () => Promise.reject(failure) })
    class Rejected {}
    const app = await bootstrap(Rejected);
    await expect(app.shutdown()).rejects.toBe(failure);
  });

  it("closes the first connection when a later one fails to initialize", async () => {
    const failure = new Error("second connection failed");
    @Module()
    @UseDrizzle(connection("first"), { name: "first" })
    @UseDrizzle(
      function* () {
        throw failure;
      },
      { name: "second" },
    )
    class Broken {}
    await expect(bootstrap(Broken)).rejects.toBe(failure);
    expect(opened.get("first")?.close).toHaveBeenCalledTimes(1);
  });

  it("leaves the client open when the options carry no close", async () => {
    const client = new PGlite();
    const database = drizzle(client);
    @Module()
    @UseDrizzle({ database })
    class HostOwned {}
    const app = await bootstrap(HostOwned);
    try {
      expect(app.get(drizzleDatabase<PgliteDatabase>())).toBe(database);
    } finally {
      await app.shutdown();
    }
    expect(client.closed).toBe(false);
    await expect(database.execute(sql`select 1`)).resolves.toBeDefined();
    await client.close();
  });

  it("rejects duplicate names, unknown names and invalid names", async () => {
    const options = { database: drizzle.mock() };
    @Module()
    @UseDrizzle(options, { name: "people" })
    @UseDrizzle(options, { name: "people" })
    class Duplicate {}
    await expect(bootstrap(Duplicate)).rejects.toThrow(
      "Duplicate provider: efkit/drizzle/connection/people",
    );

    const unknown = createToken<unknown>("unknown");
    @Module()
    @UseLayer({
      token: unknown,
      *use() {
        return yield* drizzleDatabase("nope");
      },
    })
    class Unregistered {}
    await expect(bootstrap(Unregistered)).rejects.toThrow(
      "Missing provider: efkit/drizzle/connection/nope",
    );

    expect(() => UseDrizzle(options, { name: "1bad" })).toThrow(
      new TypeError("Invalid drizzle connection name: 1bad"),
    );
  });
});
