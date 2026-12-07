import type { ModuleContext } from "@efkit/core";
import type { EventContext } from "@efkit/events";
import { it } from "@effect/vitest";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { EventBus, EventModule, On } from "@efkit/events";
import { Cause, Deferred, Effect, Exit, Fiber, Layer } from "effect";
import { RateLimiter } from "effect/persistence";
import { describe, expect } from "vitest";
import { RateLimit, rateLimitPolicy, UseRateLimit, UseRateLimiter } from "../src/index.js";

const Lifecycle = { before: ["request", "validate"], after: ["result"] } as const;
const quota = { limit: 1, windowMs: 1_000, key: () => "key" };

describe("rate-limit validation", () => {
  it("rejects malformed static policies and invalid stages at declaration time", () => {
    expect(() => rateLimitPolicy(" ", Lifecycle)).toThrow(TypeError);
    expect(() => rateLimitPolicy("empty", { before: [], after: [] })).toThrow(TypeError);
    expect(() => rateLimitPolicy("after", Lifecycle, { stage: "result" })).toThrow(TypeError);
    for (const invalid of [
      { ...quota, limit: 0 },
      { ...quota, limit: 1.5 },
      { ...quota, windowMs: 0 },
      { ...quota, windowMs: Number.POSITIVE_INFINITY },
      { ...quota, key: undefined },
    ]) {
      expect(() =>
        RateLimit({ ...invalid, namespace: "static", lifecycle: Lifecycle } as never),
      ).toThrow(TypeError);
    }
    expect(() => RateLimit({ ...quota, namespace: "", lifecycle: Lifecycle })).toThrow(TypeError);
    expect(() =>
      RateLimit({ ...quota, namespace: "empty", lifecycle: { before: [], after: [] } }),
    ).toThrow("Invalid rate limit lifecycle");
    expect(() =>
      RateLimit({ ...quota, namespace: "wrong-stage", lifecycle: Lifecycle, stage: "result" }),
    ).toThrow(TypeError);
    const Policy = rateLimitPolicy("quota", Lifecycle);
    expect(() => UseRateLimit(Policy, { ...quota, limit: -1 })).toThrow(TypeError);
    expect(() => UseRateLimit(Policy, null as never)).toThrow("Invalid rate limit quota");
    expect(() => UseRateLimit(null as never, quota)).toThrow("Invalid rate limit policy");
    expect(() => RateLimit({ ...Policy, token: 1 } as never)).toThrow("Invalid rate limit policy");
  });

  it("rejects invalid generator quotas, duplicate policies and lifecycle mismatch at bootstrap", async () => {
    const Policy = rateLimitPolicy("invalid-factory", Lifecycle);
    @On("invalid")
    @RateLimit(Policy)
    class Handler {
      handle() {}
    }
    @Module()
    @UseRateLimiter()
    @UseRateLimit(Policy, async function* () {
      return { ...quota, limit: await Promise.resolve(0) };
    })
    @UseModule(EventModule.configure({ handlers: [Handler], lifecycle: Lifecycle }))
    class Invalid {}
    await expect(Effect.runPromise(createApplication(Invalid))).rejects.toThrow(
      "Invalid rate limit quota",
    );

    @On("duplicate")
    @RateLimit(Policy)
    @RateLimit(Policy)
    class DuplicateHandler {
      handle() {}
    }
    @Module()
    @UseRateLimiter()
    @UseRateLimit(Policy, quota)
    @UseModule(EventModule.configure({ handlers: [DuplicateHandler], lifecycle: Lifecycle }))
    class Duplicate {}
    await expect(Effect.runPromise(createApplication(Duplicate))).rejects.toThrow(
      'Duplicate middleware id "rate-limit:invalid-factory" for DuplicateHandler',
    );

    @Module()
    @UseRateLimiter()
    @UseRateLimit(Policy, quota)
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: { before: ["other"], after: [] },
      }),
    )
    class WrongLifecycle {}
    await expect(Effect.runPromise(createApplication(WrongLifecycle))).rejects.toThrow(
      "Unknown middleware stage: request",
    );
  });

  it("propagates supplied store acquisition failures", async () => {
    const failure = new Error("store acquisition failed");
    const store = Layer.effect(RateLimiter.RateLimiterStore)(Effect.fail(failure));
    @Module()
    @UseRateLimiter(store)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toBe(failure);
  });

  it.effect("rejects key failures before the handler executes", () =>
    Effect.gen(function* () {
      let handled = 0;
      @On("throws")
      @RateLimit({
        ...quota,
        namespace: "throws",
        lifecycle: Lifecycle,
        key: (_context: EventContext<unknown>) => {
          throw new Error("key failed");
        },
      })
      class Throws {
        handle() {
          handled++;
        }
      }
      @On("empty")
      @RateLimit({ ...quota, namespace: "empty", lifecycle: Lifecycle, key: () => "" })
      class Empty {
        handle() {
          handled++;
        }
      }
      @Module()
      @UseRateLimiter()
      @UseModule(EventModule.configure({ handlers: [Throws, Empty], lifecycle: Lifecycle }))
      class Root {
        onApplicationExecute(module: ModuleContext) {
          const bus = module.get(EventBus);
          return Effect.gen(function* () {
            expect(yield* Effect.flip(bus.dispatchEffect("throws"))).toBeInstanceOf(TypeError);
            expect(yield* Effect.flip(bus.dispatchEffect("empty"))).toBeInstanceOf(TypeError);
            expect(handled).toBe(0);
          });
        }
      }
      yield* createApplication(Root);
    }),
  );

  it.effect("propagates supplied store errors without treating them as exhaustion", () =>
    Effect.gen(function* () {
      const failure = new RateLimiter.RateLimiterError({
        reason: new RateLimiter.RateLimitStoreError({ message: "store failed" }),
      });
      const store = Layer.succeed(RateLimiter.RateLimiterStore)({
        fixedWindow: () => Effect.fail(failure),
        tokenBucket: () => Effect.fail(failure),
        adaptiveConsume: () => Effect.fail(failure),
        adaptiveFeedback: () => Effect.fail(failure),
      });
      @On("store")
      @RateLimit({ ...quota, namespace: "store", lifecycle: Lifecycle })
      class Handler {
        handle() {
          throw new Error("handler should not run");
        }
      }
      @Module()
      @UseRateLimiter(store)
      @UseModule(EventModule.configure({ handlers: [Handler], lifecycle: Lifecycle }))
      class Root {
        onApplicationExecute(module: ModuleContext) {
          const bus = module.get(EventBus);
          return Effect.gen(function* () {
            const error = yield* Effect.flip(bus.dispatchEffect("store"));
            expect(error).toBe(failure);
            expect(error).toMatchObject({ reason: { _tag: "RateLimitStoreError" } });
          });
        }
      }
      yield* createApplication(Root);
    }),
  );

  it.effect("interrupts a dispatch waiting on the supplied store", () =>
    Effect.gen(function* () {
      const started = yield* Deferred.make<void>();
      const interrupted = yield* Deferred.make<void>();
      const wait = Deferred.succeed(started, undefined).pipe(
        Effect.andThen(Effect.never),
        Effect.onInterrupt(() => Deferred.succeed(interrupted, undefined)),
      );
      const store = Layer.succeed(RateLimiter.RateLimiterStore)({
        fixedWindow: () => wait,
        tokenBucket: () => wait,
        adaptiveConsume: () => wait,
        adaptiveFeedback: () => wait,
      });
      @On("pending")
      @RateLimit({ ...quota, namespace: "pending", lifecycle: Lifecycle })
      class Handler {
        handle() {}
      }
      @Module()
      @UseRateLimiter(store)
      @UseModule(EventModule.configure({ handlers: [Handler], lifecycle: Lifecycle }))
      class Root {
        onApplicationExecute(module: ModuleContext) {
          const bus = module.get(EventBus);
          return Effect.gen(function* () {
            const fiber = yield* Effect.forkChild(bus.dispatchEffect("pending"));
            yield* Deferred.await(started);
            yield* Fiber.interrupt(fiber);
            const result = yield* Fiber.await(fiber);
            expect(Exit.isFailure(result) && Cause.hasInterrupts(result.cause)).toBe(true);
            yield* Deferred.await(interrupted);
          });
        }
      }
      yield* createApplication(Root);
    }),
  );
});
