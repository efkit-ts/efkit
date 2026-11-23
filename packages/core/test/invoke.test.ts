import { describe, expect, expectTypeOf, it } from "@effect/vitest";
import { Cause, Context, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { invoke } from "../src/index.js";

class Users extends Context.Service<
  Users,
  {
    getUser(): Effect.Effect<{ readonly name: string }>;
  }
>()("test/invoke/users") {}

describe("class invocation", () => {
  it("keeps synchronous generator methods lazy, synchronous and typed", () => {
    let calls = 0;
    class Service {
      readonly prefix = "Hello";
      *execute() {
        calls++;
        const user = yield* (yield* Users).getUser();
        return { greeting: `${this.prefix}, ${user.name}!` };
      }
    }
    const service = new Service();
    const unprovided = invoke(() => service.execute());
    expectTypeOf(unprovided).not.toExtend<Effect.Effect<unknown, unknown>>();
    const program = unprovided.pipe(
      Effect.provideService(Users, { getUser: () => Effect.succeed({ name: "Ada" }) }),
    );
    expect(calls).toBe(0);
    const result = Effect.runSync(program);
    expect(result.greeting).toBe("Hello, Ada!");
    expect(Effect.runSync(program).greeting).toBe(result.greeting);
    expect(calls).toBe(2);
  });

  it("supports async generators, Promise yields, nested methods and plain return values", async () => {
    class Service {
      *name() {
        return (yield* (yield* Users).getUser()).name;
      }
      async *execute() {
        const name = yield* this.name();
        const punctuation = await Promise.resolve("!");
        return `${name}${punctuation}`;
      }
    }
    const result = await Effect.runPromise(
      invoke(() => new Service().execute()).pipe(
        Effect.provideService(Users, { getUser: () => Effect.succeed({ name: "Ada" }) }),
      ),
    );
    expect(result).toBe("Ada!");
    async function* promises(): AsyncGenerator<string, string, string> {
      const name = yield Promise.resolve("Grace");
      return name;
    }
    expect(await Effect.runPromise(invoke(promises))).toBe("Grace");
  });

  it.effect("resumes generator methods only after their yielded Effect completes", () =>
    Effect.gen(function* () {
      const calls: string[] = [];
      const fiber = yield* Effect.forkChild(
        invoke(function* () {
          yield* Effect.sleep("1 second");
          calls.push("resumed");
          return "done";
        }),
      );
      yield* TestClock.adjust("999 millis");
      expect(calls).toEqual([]);
      yield* TestClock.adjust("1 millis");
      expect(yield* Fiber.join(fiber)).toBe("done");
      expect(calls).toEqual(["resumed"]);
    }),
  );

  it.each([false, true])(
    "retains the caller fiber, scope and span through async=%s methods",
    async (asynchronous) => {
      const calls: string[] = [];
      const method = function* () {
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            calls.push("acquire");
          }),
          () =>
            Effect.sync(() => {
              calls.push("release");
            }),
        );
        const span = yield* Effect.currentSpan;
        const fiber = yield* Effect.withFiber((current) => Effect.succeed(current.id));
        return { span, fiber };
      };
      const execute = asynchronous
        ? async function* () {
            return yield* method();
          }
        : method;
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const fiber = yield* Effect.withFiber((current) => Effect.succeed(current.id));
            const result = yield* invoke(execute);
            expect(result.span.name).toBe("caller");
            expect(result.fiber).toBe(fiber);
            expect(calls).toEqual(["acquire"]);
          }),
        ).pipe(Effect.withSpan("caller")),
      );
      expect(calls).toEqual(["acquire", "release"]);
    },
  );

  it.each([false, true])(
    "closes async=%s generators before releasing scoped resources on failure",
    async (asynchronous) => {
      const failure = new Error("generator failed");
      const calls: string[] = [];
      const method = function* () {
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            calls.push("acquire");
          }),
          () =>
            Effect.sync(() => {
              calls.push("release");
            }),
        );
        try {
          yield* Effect.fail(failure);
        } finally {
          yield* Effect.sync(() => {
            calls.push("finally");
          });
        }
      };
      const execute = asynchronous
        ? async function* () {
            return yield* method();
          }
        : method;
      await expect(Effect.runPromise(Effect.scoped(invoke(execute)))).rejects.toBe(failure);
      expect(calls).toEqual(["acquire", "finally", "release"]);
    },
  );

  it.each([false, true])(
    "closes async=%s generators and resources on interruption",
    async (asynchronous) => {
      let entered!: () => void;
      const ready = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const calls: string[] = [];
      const method = function* () {
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            calls.push("acquire");
          }),
          () =>
            Effect.sync(() => {
              calls.push("release");
            }),
        );
        try {
          entered();
          yield* Effect.never;
        } finally {
          yield* Effect.sync(() => {
            calls.push("finally");
          });
        }
      };
      const execute = asynchronous
        ? async function* () {
            return yield* method();
          }
        : method;
      const controller = new AbortController();
      const pending = Effect.runPromiseExit(Effect.scoped(invoke(execute)), {
        signal: controller.signal,
      });
      await ready;
      controller.abort();
      const exit = await pending;
      expect(exit._tag).toBe("Failure");
      if (exit._tag === "Failure") {
        expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
      }
      expect(calls).toEqual(["acquire", "finally", "release"]);
    },
  );

  it("preserves both execution and generator-finally failures", async () => {
    const failure = new Error("work failed");
    const cleanup = new Error("finally failed");
    const exit = await Effect.runPromiseExit(
      invoke(function* () {
        try {
          yield* Effect.fail(failure);
        } finally {
          yield* Effect.fail(cleanup);
        }
      }),
    );
    expect(exit._tag).toBe("Failure");
    if (exit._tag === "Failure") {
      expect(
        exit.cause.reasons.some((reason) => reason._tag === "Fail" && reason.error === failure),
      ).toBe(true);
      expect(
        exit.cause.reasons.some((reason) => reason._tag === "Fail" && reason.error === cleanup),
      ).toBe(true);
    }
  });

  it("preserves ordinary iterable results and does not execute Effects returned as data", () => {
    const values = [1, 2, 3];
    expect(Effect.runSync(invoke(() => values))).toBe(values);
    const inner = Effect.succeed("data");
    expect(Effect.runSync(invoke(() => Effect.succeed(inner)))).toBe(inner);
  });

  it("reads thenable accessors once and preserves their original failures", async () => {
    let reads = 0;
    // oxlint-disable-next-line unicorn/no-thenable -- Exercise supported PromiseLike invocation results.
    const value = Object.defineProperty({}, "then", {
      get() {
        reads++;
        return (resolve: (value: string) => void) => resolve("value");
      },
    });
    expect(await Effect.runPromise(invoke(() => value))).toBe("value");
    expect(reads).toBe(1);
    const failure = new Error("then accessor failed");
    // oxlint-disable-next-line unicorn/no-thenable -- Preserve errors from a PromiseLike accessor.
    const broken = Object.defineProperty({}, "then", {
      get() {
        throw failure;
      },
    });
    await expect(Effect.runPromise(invoke(() => broken))).rejects.toBe(failure);
  });

  it("isolates overlapping calls to the same generator method", async () => {
    class Current extends Context.Service<Current, string>()("test/invoke/current") {}
    let entered = 0;
    let release!: () => void;
    const together = new Promise<void>((resolve) => {
      release = resolve;
    });
    class Service {
      *execute() {
        const before = yield* Current;
        if (++entered === 2) {
          release();
        }
        yield* Effect.promise(() => together);
        return [before, yield* Current];
      }
    }
    const service = new Service();
    const results = await Effect.runPromise(
      Effect.all(
        [
          invoke(() => service.execute()).pipe(Effect.provideService(Current, "first")),
          invoke(() => service.execute()).pipe(Effect.provideService(Current, "second")),
        ],
        { concurrency: "unbounded" },
      ),
    );
    expect(results).toEqual([
      ["first", "first"],
      ["second", "second"],
    ]);
  });

  it("reports invalid generator steps and still closes the iterator", async () => {
    let closed = false;
    const malformed = {
      [Symbol.iterator]() {
        return this;
      },
      next() {
        return 1;
      },
      return() {
        closed = true;
        return { done: true, value: undefined };
      },
      throw(error: unknown) {
        throw error;
      },
    };
    await expect(Effect.runPromise(invoke(() => malformed))).rejects.toThrow(
      "Generator methods must produce iterator results",
    );
    expect(closed).toBe(true);
  });

  it("waits for a non-cancellable async-generator await before releasing its resources", async () => {
    let enter!: () => void;
    let finish!: () => void;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let active = false;
    let closed = false;
    async function* execute() {
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          active = true;
        }),
        () =>
          Effect.sync(() => {
            active = false;
          }),
      );
      try {
        enter();
        await gate;
      } finally {
        closed = true;
      }
    }
    const controller = new AbortController();
    const running = Effect.runPromiseExit(Effect.scoped(invoke(execute)), {
      signal: controller.signal,
    });
    await entered;
    controller.abort();
    await Promise.resolve();
    expect(active).toBe(true);
    expect(closed).toBe(false);
    finish();
    const exit = await running;
    expect(exit._tag).toBe("Failure");
    expect(closed).toBe(true);
    expect(active).toBe(false);
  });
});
