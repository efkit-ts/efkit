import { it } from "@effect/vitest";
import { bootstrap } from "@efkit/app/host";
import { createToken, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { Cause, Context, Deferred, Effect, Exit, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { expect, expectTypeOf } from "vitest";
import { retry, Retry, RetryPolicy, UseRetry } from "../src/index.js";

it("injects named policies per application and merges method overrides without mutating the policy", async () => {
  const name = Symbol("remote-read");
  const limit = createToken<number>("limit");
  const failed = new Error("unavailable");
  const transient = new Error("try later");
  const decisions: unknown[] = [];
  class Client {
    calls = 0;
    @Retry(name)
    async read(key: string) {
      this.calls++;
      if (key !== "ok") {
        throw transient;
      }
      return key;
    }
    @Retry(name, { attempts: 5 })
    async denied() {
      this.calls++;
      throw failed;
    }
  }
  function root(attempts: number) {
    @Module()
    @UseLayer(limit, attempts)
    @UseRetry({ name }, function* () {
      const count: number = yield* serviceKey(limit);
      return {
        attempts: count,
        failPolicy: (err: unknown) => {
          decisions.push(err);
          return err === transient ? RetryPolicy.Retry : RetryPolicy.Fail;
        },
      };
    })
    @UseLayer(Client)
    class Root {}
    return Root;
  }
  const a = await bootstrap(root(2));
  try {
    const b = await bootstrap(root(3));
    try {
      const ca = a.get(Client),
        cb = b.get(Client);
      await Promise.all([
        expect(ca.read("no")).rejects.toBe(transient),
        expect(cb.read("no")).rejects.toBe(transient),
      ]);
      expect([ca.calls, cb.calls]).toEqual([2, 3]);
      await expect(cb.denied()).rejects.toBe(failed);
      expect(cb.calls).toBe(4);
      expect(decisions).toContain(failed);
      await expect(ca.read("ok")).resolves.toBe("ok");
    } finally {
      await b.shutdown();
    }
  } finally {
    await a.shutdown();
  }
});

it("preserves dependencies across stacked retry decorators", async () => {
  const failure = new Error("failed");
  let calls = 0;
  class Client {
    @Retry("outer")
    @Retry("inner")
    async read() {
      calls++;
      throw failure;
    }
  }
  @Module()
  @UseRetry({ name: "outer" }, { attempts: 2 })
  @UseRetry({ name: "inner" }, { attempts: 2 })
  @UseLayer(Client)
  class Root {}
  const app = await bootstrap(Root);
  try {
    await expect(app.get(Client).read()).rejects.toBe(failure);
    expect(calls).toBe(4);
  } finally {
    await app.shutdown();
  }
});

it.effect(
  "retries Effect methods on the caller's clock with the caller's services and preserves the return type",
  () =>
    Effect.gen(function* () {
      const Prefix = Context.Service<string>("test/retry-prefix");
      const attempts: number[] = [];
      class Worker {
        calls = 0;
        @Retry("lookup", { attempts: 3 })
        lookup(id: string) {
          return Effect.gen({ self: this }, function* () {
            const prefix = yield* Prefix;
            if (++this.calls < 3) {
              return yield* Effect.fail("transient" as const);
            }
            return prefix + id;
          });
        }
      }
      @Module()
      @UseRetry(
        { name: "lookup" },
        {
          attempts: 1,
          backoff: (n) => {
            attempts.push(n);
            return n * 100;
          },
        },
      )
      @UseLayer(Worker)
      class Root {}
      const app = yield* Effect.acquireRelease(
        Effect.promise(() => bootstrap(Root)),
        (app) => Effect.promise(() => app.shutdown()),
      );
      const worker = app.get(Worker);
      const task = worker.lookup("42");
      expectTypeOf(task).toEqualTypeOf<Effect.Effect<string, "transient", string>>();
      expect(worker.calls).toBe(0);
      const fiber = yield* task.pipe(
        Effect.provideService(Prefix, "item:"),
        Effect.forkChild({ startImmediately: true }),
      );
      yield* TestClock.adjust("99 millis");
      expect(worker.calls).toBe(1);
      yield* TestClock.adjust("1 millis");
      expect(worker.calls).toBe(2);
      yield* TestClock.adjust("199 millis");
      expect(worker.calls).toBe(2);
      yield* TestClock.adjust("1 millis");
      expect(yield* Fiber.join(fiber)).toBe("item:42");
      expect(attempts).toEqual([1, 2]);
    }),
);

it.effect("does not retry defects and stops a pending backoff on interruption", () =>
  Effect.gen(function* () {
    const died = new Error("defect");
    let runs = 0;
    const exit = yield* Effect.exit(
      retry({ attempts: 3 }, () => {
        runs++;
        return Effect.die(died);
      }),
    );
    expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(died);
    expect(runs).toBe(1);
    const sleeping = yield* Deferred.make<void>();
    let tries = 0;
    const fiber = yield* retry({ attempts: 2, backoff: () => 10_000 }, () =>
      Effect.gen(function* () {
        tries++;
        yield* Deferred.succeed(sleeping, undefined);
        return yield* Effect.fail("transient");
      }),
    ).pipe(Effect.forkChild({ startImmediately: true }));
    yield* Deferred.await(sleeping);
    yield* Fiber.interrupt(fiber);
    yield* TestClock.adjust("20 seconds");
    expect(tries).toBe(1);
  }),
);

it("validates attempts before calling a standalone function, and never sleeps after exhaustion", async () => {
  let calls = 0;
  const err = new Error("no reply");
  const delays: number[] = [];
  const work = async () => {
    calls++;
    throw err;
  };
  expect(() => retry({ attempts: 0 }, work)).toThrow("positive safe integer");
  expect(calls).toBe(0);
  await expect(
    retry(
      {
        attempts: 3,
        backoff: (n) => {
          delays.push(n);
          return 0;
        },
      },
      work,
    ),
  ).rejects.toBe(err);
  expect(calls).toBe(3);
  expect(delays).toEqual([1, 2]);
});

it("rejects invisible method dependencies at bootstrap instead of falling back to another module's policy", async () => {
  @Module()
  @UseRetry({ name: "private" }, { attempts: 2 })
  class Owner {}
  class Client {
    @Retry("private") async read() {
      return 1;
    }
  }
  @Module()
  @UseLayer(Client)
  class Consumer {}
  @Module()
  @UseModule(Owner)
  @UseModule(Consumer)
  class Root {}
  await expect(bootstrap(Root)).rejects.toThrow("cannot access provider");
});

it("rejects an invalid value at decoration and an invalid generator result at bootstrap", async () => {
  expect(() => UseRetry({ name: "invalid" }, { attempts: 0 })).toThrow("positive safe integer");
  @Module()
  @UseRetry({ name: "invalid" }, function* () {
    return { attempts: 0 };
  })
  class Root {}
  await expect(bootstrap(Root)).rejects.toThrow("positive safe integer");
});
