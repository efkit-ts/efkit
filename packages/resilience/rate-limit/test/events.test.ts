import type { ModuleContext } from "@efkit/core";
import type { EventContext } from "@efkit/events";
import { it } from "@effect/vitest";
import { createApplication } from "@efkit/app";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { EventBus, EventModule, Middleware, On, OnStage } from "@efkit/events";
import { Cause, Effect, Exit } from "effect";
import { RateLimiter } from "effect/persistence";
import { TestClock } from "effect/testing";
import { describe, expect } from "vitest";
import { RateLimit, rateLimitPolicy, UseRateLimit, UseRateLimiter } from "../src/index.js";

const Lifecycle = { before: ["request", "validate"], after: ["result"] } as const;
// The first event of a chain is its own correlation, so dispatches that name none share a bucket.
const key = (context: EventContext<unknown>) =>
  context.event.correlationid === context.event.id ? "shared" : context.event.correlationid;

describe("event rate limiting", () => {
  it.effect("atomically admits three concurrent events and refills on the Effect clock", () =>
    Effect.gen(function* () {
      let handled = 0;
      @On("limited")
      @RateLimit({ lifecycle: Lifecycle, namespace: "concurrent", limit: 3, windowMs: 1_000, key })
      class Handler {
        handle() {
          handled++;
        }
      }
      @Module()
      @UseRateLimiter()
      @UseModule(EventModule.configure({ handlers: [Handler], lifecycle: Lifecycle }))
      class Root {
        onApplicationExecute(module: ModuleContext) {
          const bus = module.get(EventBus);
          return Effect.gen(function* () {
            const exits = yield* Effect.all(
              Array.from({ length: 10 }, () => Effect.exit(bus.dispatchEffect("limited"))),
              { concurrency: "unbounded" },
            );
            expect(exits.filter(Exit.isSuccess)).toHaveLength(3);
            const rejected = exits.filter(Exit.isFailure);
            expect(rejected).toHaveLength(7);
            for (const exit of rejected) {
              const error = Cause.squash(exit.cause);
              expect(error).toBeInstanceOf(RateLimiter.RateLimiterError);
              expect(error).toMatchObject({ reason: { _tag: "RateLimitExceeded" } });
            }
            expect(handled).toBe(3);
            yield* TestClock.adjust("1 second");
            yield* bus.dispatchEffect("limited");
            expect(handled).toBe(4);
          });
        }
      }
      yield* createApplication(Root);
    }),
  );

  it.effect("isolates keys and namespaces while sharing a namespace across handlers", () =>
    Effect.gen(function* () {
      const options = {
        lifecycle: Lifecycle,
        namespace: "shared",
        limit: 1,
        windowMs: 60_000,
        key,
      };
      @On("one")
      @RateLimit(options)
      class One {
        handle() {
          return "one";
        }
      }
      @On("two")
      @RateLimit(options)
      class Two {
        handle() {
          return "two";
        }
      }
      @On("other")
      @RateLimit({ ...options, namespace: "other" })
      class Other {
        handle() {
          return "other";
        }
      }
      @On("first-ambiguous")
      @RateLimit({ ...options, namespace: "a:b", key: () => "c" })
      class FirstAmbiguous {
        handle() {
          return "first";
        }
      }
      @On("second-ambiguous")
      @RateLimit({ ...options, namespace: "a", key: () => "b:c" })
      class SecondAmbiguous {
        handle() {
          return "second";
        }
      }
      @Module()
      @UseRateLimiter()
      @UseModule(
        EventModule.configure({
          handlers: [One, Two, Other, FirstAmbiguous, SecondAmbiguous],
          lifecycle: Lifecycle,
        }),
      )
      class Root {
        onApplicationExecute(module: ModuleContext) {
          const bus = module.get(EventBus);
          return Effect.gen(function* () {
            expect(yield* bus.dispatchEffect("one", { correlationId: "a" })).toBe("one");
            const failure = yield* Effect.flip(bus.dispatchEffect("two", { correlationId: "a" }));
            expect(failure).toBeInstanceOf(RateLimiter.RateLimiterError);
            expect(yield* bus.dispatchEffect("two", { correlationId: "b" })).toBe("two");
            expect(yield* bus.dispatchEffect("other", { correlationId: "a" })).toBe("other");
            expect(yield* bus.dispatchEffect("first-ambiguous")).toBe("first");
            expect(yield* bus.dispatchEffect("second-ambiguous")).toBe("second");
          });
        }
      }
      yield* createApplication(Root);
    }),
  );

  it.effect("runs first at its chosen stage and rejects before later hooks", () =>
    Effect.gen(function* () {
      const calls: string[] = [];
      @Middleware()
      class Observe {
        @OnStage(Lifecycle, "request")
        request() {
          calls.push("request");
        }
        @OnStage(Lifecycle, "validate")
        validate() {
          calls.push("validate");
        }
      }
      @On("ordered")
      @RateLimit({
        lifecycle: Lifecycle,
        stage: "validate",
        namespace: "ordered",
        limit: 1,
        windowMs: 60_000,
        key: () => {
          calls.push("limit");
          return "one";
        },
      })
      class Handler {
        handle() {
          calls.push("handle");
        }
      }
      @Module()
      @UseRateLimiter()
      @UseModule(
        EventModule.configure({
          handlers: [Handler],
          lifecycle: Lifecycle,
        }),
      )
      class Root {
        onApplicationExecute(module: ModuleContext) {
          const bus = module.get(EventBus);
          return Effect.gen(function* () {
            yield* bus.dispatchEffect("ordered");
            expect(calls).toEqual(["request", "limit", "validate", "handle"]);
            calls.length = 0;
            const error = yield* Effect.flip(bus.dispatchEffect("ordered"));
            expect(error).toBeInstanceOf(RateLimiter.RateLimiterError);
            expect(calls).toEqual(["request", "limit"]);
          });
        }
      }
      yield* createApplication(Root, { events: { middleware: [Observe] } });
    }),
  );

  it.effect("resolves injected sync and async policies and charges only decorated handlers", () =>
    Effect.gen(function* () {
      const quota = { limit: 1, windowMs: 60_000, key };
      class Settings {
        readonly quota = quota;
      }
      const Sync = rateLimitPolicy<EventContext<unknown>>("sync-policy", Lifecycle);
      const Async = rateLimitPolicy<EventContext<unknown>>("async-policy", Lifecycle);
      let factories = 0;
      @On("first")
      @RateLimit(Sync)
      @RateLimit(Async)
      class First {
        handle() {
          return "first";
        }
      }
      @On("second")
      @RateLimit(Sync)
      class Second {
        handle() {
          return "second";
        }
      }
      @On("third")
      @RateLimit(Async)
      class Third {
        handle() {
          return "third";
        }
      }
      @On("unlimited")
      class Unlimited {
        handle() {
          return "unlimited";
        }
      }
      @Module()
      @UseLayer(Settings)
      @UseRateLimiter()
      @UseRateLimit(Sync, function* () {
        factories++;
        return (yield* serviceKey(Settings)).quota;
      })
      @UseRateLimit(Async, async function* () {
        factories++;
        return (yield* serviceKey(Settings)).quota;
      })
      @UseModule(
        EventModule.configure({
          handlers: [First, Second, Third, Unlimited],
          lifecycle: Lifecycle,
        }),
      )
      class Root {
        onApplicationExecute(module: ModuleContext) {
          const bus = module.get(EventBus);
          return Effect.gen(function* () {
            expect(factories).toBe(2);
            expect(yield* bus.dispatchEffect("first")).toBe("first");
            expect(yield* Effect.flip(bus.dispatchEffect("second"))).toBeInstanceOf(
              RateLimiter.RateLimiterError,
            );
            expect(yield* Effect.flip(bus.dispatchEffect("third"))).toBeInstanceOf(
              RateLimiter.RateLimiterError,
            );
            expect(yield* bus.dispatchEffect("unlimited")).toBe("unlimited");
            expect(yield* bus.dispatchEffect("unlimited")).toBe("unlimited");
          });
        }
      }
      yield* createApplication(Root);
    }),
  );

  it("reports missing policy and limiter providers during bootstrap", async () => {
    const Policy = rateLimitPolicy<EventContext<unknown>>("missing", Lifecycle);
    @On("missing")
    @RateLimit(Policy)
    class Handler {
      handle() {}
    }
    @Module()
    @UseRateLimiter()
    @UseModule(EventModule.configure({ handlers: [Handler], lifecycle: Lifecycle }))
    class MissingPolicy {}
    await expect(Effect.runPromise(createApplication(MissingPolicy))).rejects.toThrow(
      "Missing provider: Symbol(missing)",
    );

    @Module()
    @UseRateLimit(Policy, { limit: 1, windowMs: 1_000, key })
    @UseModule(EventModule.configure({ handlers: [Handler], lifecycle: Lifecycle }))
    class MissingLimiter {}
    await expect(Effect.runPromise(createApplication(MissingLimiter))).rejects.toThrow(
      "Missing provider: ~effect/persistence/RateLimiter",
    );
  });

  it("uses the owning module's ordinary policy visibility", async () => {
    const Policy = rateLimitPolicy<EventContext<unknown>>("visibility", Lifecycle);
    @On("visible")
    @RateLimit(Policy)
    class VisibleHandler {
      handle() {
        return "visible";
      }
    }
    @On("hidden")
    @RateLimit(Policy)
    class HiddenHandler {
      handle() {}
    }
    @Module({ visibility: "global" })
    @UseRateLimiter()
    class Limiter {}
    @Module()
    @UseRateLimit(Policy, { limit: 1, windowMs: 1_000, key })
    class Policies {}
    @Module()
    @UseModule(Policies)
    @UseModule(EventModule.configure({ handlers: [VisibleHandler], lifecycle: Lifecycle }))
    class Visible {
      async onApplicationExecute(module: ModuleContext) {
        await expect(module.get(EventBus).dispatch("visible")).resolves.toBe("visible");
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [HiddenHandler], lifecycle: Lifecycle }))
    class Hidden {}
    @Module()
    @UseModule(Limiter)
    @UseModule(Visible)
    class VisibleRoot {}
    await Effect.runPromise(createApplication(VisibleRoot));
    @Module()
    @UseModule(Limiter)
    @UseModule(Policies)
    @UseModule(Hidden)
    class HiddenRoot {}
    await expect(Effect.runPromise(createApplication(HiddenRoot))).rejects.toThrow(
      "Hidden cannot access provider",
    );
  });
});
