import { metadata } from "@efkit/core/extension";
import { Cause, Deferred, Duration, Effect, Exit, Fiber } from "effect";
import { describe, expect, it, vi } from "vitest";
import type {
  EventContext,
  EventErrorContext,
  EventLifecycle,
  HandlerClass,
} from "../src/index.js";
import {
  AnyLifecycle,
  createBus,
  createLifecycleRunner,
  eventMetadata,
  EventPriority,
  EventTimeoutError,
  Middleware,
  On,
  OnError,
  OnStage,
} from "../src/index.js";

const Lifecycle = {
  before: ["validate"],
  after: ["result"],
} as const satisfies EventLifecycle;

describe("standalone createBus", () => {
  it("dispatches decorated handlers without EventModule, an application or a module graph", async () => {
    @On("greeting:hello")
    class Hello {
      handle(context: EventContext<string>) {
        return `hello ${context.input}`;
      }
    }
    const bus = createBus(Lifecycle, { handlers: [Hello] });
    await expect(bus.dispatch("greeting:hello")).resolves.toBe("hello greeting:hello");
    await bus.close();
  });

  it("returns handler input and pattern parameters", async () => {
    @On("room.{id}")
    class Room {
      handle(context: EventContext<string>) {
        return { input: context.input, id: context.params?.id, subject: context.event.subject };
      }
    }
    const bus = createBus(Lifecycle, { handlers: [Room] });
    await expect(bus.dispatch("room.42")).resolves.toEqual({
      input: "room.42",
      id: "42",
      subject: "room.{id}",
    });
    await bus.close();
  });

  it("keys a handler without @On by its class", async () => {
    class Plain {
      handle() {
        return "plain";
      }
    }
    const bus = createBus(Lifecycle, { handlers: [Plain] });
    await expect(bus.dispatch(new Plain())).resolves.toBe("plain");
    await bus.close();
  });

  it("expands AnyLifecycle hooks into every stage of the bus lifecycle", async () => {
    const seen: string[] = [];
    @Middleware()
    class Probe {
      @OnStage(AnyLifecycle, "before")
      before() {
        seen.push("before");
      }
      @OnStage(AnyLifecycle, "after")
      after() {
        seen.push("after");
      }
    }
    @On("ping")
    class Ping {
      handle() {
        seen.push("ping");
      }
    }
    const bus = createBus(
      { before: ["auth", "validate"], after: ["result"] },
      { handlers: [Ping], middleware: [Probe] },
    );
    await bus.dispatch("ping");
    expect(seen).toEqual(["before", "before", "ping", "after"]);
    await bus.close();
  });

  it("runs explicit middleware in declaration order and honors priority and prepend", async () => {
    const seen: string[] = [];
    @Middleware()
    class First {
      @OnStage(Lifecycle, "validate")
      before() {
        seen.push("first:before");
      }
      @OnStage(Lifecycle, "result")
      after(context: EventContext) {
        context.result = `${String(context.result)}:first`;
        seen.push("first:after");
      }
    }
    @Middleware()
    class Second {
      @OnStage(Lifecycle, "validate", { priority: EventPriority.FIRST })
      before() {
        seen.push("second:before");
      }
      @OnStage(Lifecycle, "validate", { prepend: true })
      early() {
        seen.push("second:early");
      }
      @OnStage(Lifecycle, "result")
      after(context: EventContext) {
        context.result = `${String(context.result)}:second`;
        seen.push("second:after");
      }
    }
    @On("ordered")
    class Handler {
      handle() {
        seen.push("handle");
        return "value";
      }
    }
    const bus = createBus(Lifecycle, { handlers: [Handler], middleware: [First, Second] });
    await expect(bus.dispatch("ordered")).resolves.toBe("value:first:second");
    expect(seen).toEqual([
      "second:before",
      "second:early",
      "first:before",
      "handle",
      "first:after",
      "second:after",
    ]);
    await bus.close();
  });

  it("orders app-wide and handler-attached middleware scopes like EventModule", async () => {
    const seen: string[] = [];
    @Middleware()
    class Global {
      @OnStage(Lifecycle, "validate")
      before() {
        seen.push("global:before");
      }
      @OnStage(Lifecycle, "result")
      after() {
        seen.push("global:after");
      }
    }
    @Middleware()
    class Local {
      @OnStage(Lifecycle, "validate")
      before() {
        seen.push("local:before");
      }
      @OnStage(Lifecycle, "result")
      after() {
        seen.push("local:after");
      }
    }
    @On("scoped")
    class Handler {
      handle() {
        seen.push("handle");
        return "ok";
      }
    }
    metadata.add(eventMetadata.attached, Handler, { middleware: Local, scope: "local" }, true);
    const bus = createBus(Lifecycle, { handlers: [Handler], middleware: [Global] });
    await expect(bus.dispatch("scoped")).resolves.toBe("ok");
    expect(seen).toEqual([
      "global:before",
      "local:before",
      "handle",
      "local:after",
      "global:after",
    ]);
    await bus.close();
  });

  it("passes parameters to parameterized middleware", async () => {
    @Middleware()
    class Tag {
      @OnStage(Lifecycle, "result")
      tag(context: EventContext, parameters?: { readonly suffix: string }) {
        context.result = `${String(context.result)}${parameters?.suffix}`;
      }
    }
    @On("tagged")
    class Handler {
      handle() {
        return "tagged";
      }
    }
    const bus = createBus(Lifecycle, {
      handlers: [Handler],
      middleware: [{ middleware: Tag, parameters: { suffix: "!" } }],
    });
    await expect(bus.dispatch("tagged")).resolves.toBe("tagged!");
    await bus.close();
  });

  it("rejects middleware that has no hooks for the supplied lifecycle identity", () => {
    const Copy = { ...Lifecycle } as const satisfies EventLifecycle;
    @Middleware()
    class Wrong {
      @OnStage(Copy, "validate")
      before() {}
    }
    expect(() => createBus(Lifecycle, { middleware: [Wrong] })).toThrow("Unknown middleware stage");
  });

  it("runs matching error handlers and preserves the original failure", async () => {
    class Boom extends Error {}
    const seen: string[] = [];
    @On("explode")
    class Explode {
      handle() {
        throw new Boom("boom");
      }
    }
    @OnError(Boom)
    class OnBoom {
      handle(context: EventErrorContext) {
        seen.push(`error:${(Cause.squash(context.cause) as Boom).message}`);
      }
    }
    const bus = createBus(Lifecycle, { handlers: [Explode], errorHandlers: [OnBoom] });
    await expect(bus.dispatch("explode")).rejects.toThrow(Boom);
    expect(seen).toEqual(["error:boom"]);
    await bus.close();
  });

  it("applies the bus and per-dispatch execution budgets", async () => {
    @On("slow", { timeout: Duration.millis(10) })
    class Slow {
      handle() {
        return Effect.sleep(Duration.millis(50)).pipe(Effect.as("done"));
      }
    }
    const bus = createBus(Lifecycle, { handlers: [Slow] });
    const exit = await Effect.runPromiseExit(bus.dispatchEffect("slow"));
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      expect(exit.cause.toString()).toContain("EventTimeoutError");
    }
    await bus.close();

    @On("slower")
    class Slower {
      handle() {
        return Effect.sleep(Duration.millis(50)).pipe(Effect.as("done"));
      }
    }
    const timed = createBus(Lifecycle, { handlers: [Slower], timeout: Duration.millis(10) });
    await expect(timed.dispatch("slower")).rejects.toBeInstanceOf(EventTimeoutError);
    await timed.close();
  });

  it("stops admission, drains pending dispatches and closes", async () => {
    const started = Effect.runSync(Deferred.make<void>());
    const release = Effect.runSync(Deferred.make<void>());
    @On("wait")
    class Wait {
      handle() {
        return Effect.gen(function* () {
          yield* Deferred.succeed(started, undefined);
          yield* Deferred.await(release);
          return "settled";
        });
      }
    }
    const bus = createBus(Lifecycle, { handlers: [Wait] });
    const pending = bus.dispatch("wait");
    await Effect.runPromise(Deferred.await(started));
    bus.stop();
    await expect(bus.dispatch("wait")).rejects.toThrow("EventBus is shut down");
    const draining = bus.drain();
    await Effect.runPromise(Deferred.succeed(release, undefined));
    await expect(pending).resolves.toBe("settled");
    await expect(draining).resolves.toBeUndefined();
    await bus.close();
  });

  it("drains failures as an AggregateError and close stops then drains", async () => {
    const failure = new Error("failed");
    let enter!: () => void;
    let finish!: () => void;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    @On("fail")
    class Fail {
      async handle() {
        enter();
        await gate;
        throw failure;
      }
    }
    const bus = createBus(Lifecycle, { handlers: [Fail] });
    const pending = bus.dispatch("fail");
    await entered;
    bus.stop();
    const draining = bus.drain().catch((error: unknown) => error);
    finish();
    await expect(pending).rejects.toBe(failure);
    const error = await draining;
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors).toEqual([failure]);
    await bus.close();
    await expect(bus.dispatch("fail")).rejects.toThrow("EventBus is shut down");
  });

  it("gives each bus its own handler and middleware instances", async () => {
    @Middleware()
    class Counting {
      #count = 0;
      @OnStage(Lifecycle, "result")
      tag(context: EventContext) {
        this.#count += 1;
        context.result = `${String(context.result)}:${this.#count}`;
      }
    }
    @On("who")
    class Who {
      #count = 0;
      handle() {
        this.#count += 1;
        return this.#count;
      }
    }
    const first = createBus(Lifecycle, { handlers: [Who], middleware: [Counting] });
    const second = createBus(Lifecycle, { handlers: [Who], middleware: [Counting] });
    await expect(first.dispatch("who")).resolves.toBe("1:1");
    await expect(first.dispatch("who")).resolves.toBe("2:2");
    await expect(second.dispatch("who")).resolves.toBe("1:1");
    // Closing one bus leaves the other usable.
    await first.close();
    await expect(second.dispatch("who")).resolves.toBe("2:2");
    await second.close();
  });

  it("creates a standalone lifecycle runner", async () => {
    const runner = createLifecycleRunner();
    const result = await runner.run({
      name: "test",
      context: (store) => ({ store, result: undefined }),
      stages: [{ name: "handle", captureResult: true, hooks: [() => "ok"] }],
    });
    expect(result).toBe("ok");
  });

  it("compiles handler lifecycles during bus construction and reuses them for dispatch", async () => {
    const runner = createLifecycleRunner();
    const compile = vi.spyOn(runner, "compile");
    @On("compiled")
    class Compiled {
      handle() {
        return "ok";
      }
    }
    const bus = createBus(Lifecycle, { handlers: [Compiled], runner });
    expect(compile).toHaveBeenCalledTimes(1);
    await expect(bus.dispatch("compiled")).resolves.toBe("ok");
    await expect(bus.dispatch("compiled")).resolves.toBe("ok");
    expect(compile).toHaveBeenCalledTimes(1);
    await bus.close();
  });

  it("rejects malformed lifecycle stages and handler classes", () => {
    expect(() => createBus({ before: ["same"], after: ["same"] } as EventLifecycle)).toThrow(
      "Event lifecycle stages must be nonempty and unique",
    );
    expect(() => createBus(Lifecycle, { handlers: [{} as unknown as HandlerClass] })).toThrow(
      "Event bus handlers must be handler classes",
    );
  });

  it("cancels pending work when the dispatch is interrupted", async () => {
    const cleaned = vi.fn();
    let enter!: () => void;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    @On("interruptible")
    class Interruptible {
      handle() {
        return Effect.gen(function* () {
          enter();
          return yield* Effect.never;
        }).pipe(
          Effect.onInterrupt(() =>
            Effect.sync(() => {
              cleaned();
            }),
          ),
        );
      }
    }
    const bus = createBus(Lifecycle, { handlers: [Interruptible] });
    const fiber = Effect.runFork(bus.dispatchEffect("interruptible"));
    await entered;
    await Effect.runPromise(Fiber.interrupt(fiber));
    expect(cleaned).toHaveBeenCalledTimes(1);
    await bus.close();
  });
});
