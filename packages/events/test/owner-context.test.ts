import type { ApplicationOptions } from "@efkit/app";
import type { ApplicationContext } from "@efkit/core";
import type { Token } from "@efkit/core/contracts";
import { createApplication } from "@efkit/app";
import {
  ConfigService,
  invoke,
  Module,
  ModuleEffectContext,
  serviceKey,
  UseLayer,
  UseModule,
} from "@efkit/core";
import { Cause, Context, Effect, Exit, Layer, Logger, Option } from "effect";
import { describe, expect, it } from "vitest";
import type { EventContext, HandlerClass } from "../src/index.js";
import { EventBus, On, OnError, UseEvents } from "../src/index.js";

class Greeting extends Context.Service<Greeting, { readonly text: string }>()("test/Greeting") {}
class Farewell extends Context.Service<Farewell, { readonly text: string }>()("test/Farewell") {}
class Parting extends Context.Service<Parting, { readonly text: string }>()("test/Parting") {}
class Secret extends Context.Service<Secret, { readonly code: string }>()("test/Secret") {}
class Caller extends Context.Service<Caller, { readonly id: string }>()("test/Caller") {}

/** The `serviceKey` fact the compiler emits for a class and its tokens. */
function facts(target: object, ...tokens: readonly Token[]) {
  Object.defineProperty(target, Symbol.for("efkit:service-dependencies"), {
    value: Object.freeze({ dependencies: () => tokens }),
  });
}

async function withApp(
  root: Parameters<typeof createApplication>[0],
  body: (app: ApplicationContext, bus: EventBus) => Promise<void>,
  options?: ApplicationOptions,
): Promise<void> {
  @Module()
  @UseModule(root)
  @UseEvents()
  class Harness {
    onApplicationExecute(_module: unknown, app: ApplicationContext) {
      return body(app, app.get(EventBus));
    }
  }
  await Effect.runPromise(createApplication(Harness, options));
}

describe("owner Effect context in dispatch", () => {
  it("lets a handler read an Effect-key provider of its own module", async () => {
    @On("hello")
    class Hello {
      *handle() {
        return (yield* Greeting).text;
      }
    }
    @Module()
    @UseLayer({ token: Greeting, use: { text: "hi" } })
    @UseEvents({ handlers: [Hello] })
    class Greetings {}
    await withApp(Greetings, async (app, bus) => {
      await expect(bus.dispatch("hello")).resolves.toBe("hi");
      expect(app.get(ModuleEffectContext).affects(Greetings)).toBe(true);
    });
  });

  it("reads a native Layer service declared by the module", async () => {
    @On("parting")
    class PartingHandler {
      *handle() {
        return (yield* Parting).text;
      }
    }
    @Module()
    @UseLayer(Layer.succeed(Parting)({ text: "later" }))
    @UseEvents({ handlers: [PartingHandler] })
    class Partings {}
    await withApp(Partings, async (_app, bus) => {
      await expect(bus.dispatch("parting")).resolves.toBe("later");
    });
  });

  it("skips projection for every module of an application without Effect keys or Layers", async () => {
    @On("plain")
    class Plain {
      handle() {
        return "done";
      }
    }
    @Module()
    @UseEvents({ handlers: [Plain] })
    class Root {}
    await withApp(Root, async (app, bus) => {
      const contexts = app.get(ModuleEffectContext);
      expect(contexts.affects(Root)).toBe(false);
      expect(contexts.project(Root, Context.empty())).toBeUndefined();
      await expect(bus.dispatch("plain")).resolves.toBe("done");
    });
  });

  it("fails a handler that reads an Effect-key provider its module cannot see", async () => {
    @On("other")
    class Other {
      *handle() {
        return (yield* Greeting).text;
      }
    }
    @Module()
    @UseLayer({ token: Greeting, use: { text: "hi" } })
    class Greetings {}
    @Module()
    @UseEvents({ handlers: [Other] })
    class Elsewhere {}
    @Module()
    @UseModule(Greetings)
    @UseModule(Elsewhere)
    class Root {}
    await withApp(Root, async (_app, bus) => {
      await expect(bus.dispatch("other")).rejects.toThrow(/Greeting/);
    });
  });

  it("gives a nested dispatch the child owner's keys", async () => {
    let bus: EventBus;
    @On("inner")
    class Inner {
      *handle() {
        return (yield* Farewell).text;
      }
    }
    @On("outer")
    class Outer {
      *handle() {
        return `${(yield* Greeting).text} then ${String(yield* bus.dispatchEffect("inner"))}`;
      }
    }
    @Module()
    @UseLayer({ token: Farewell, use: { text: "bye" } })
    @UseEvents({ handlers: [Inner] })
    class Others {}
    @Module()
    @UseLayer({ token: Greeting, use: { text: "hi" } })
    @UseEvents({ handlers: [Outer] })
    class Greetings {}
    @Module()
    @UseModule(Greetings)
    @UseModule(Others)
    class Root {}
    await withApp(Root, async (_app, running) => {
      bus = running;
      await expect(Effect.runPromise(bus.dispatchEffect("outer"))).resolves.toBe("hi then bye");
    });
  });

  it("gives an owned child dispatch the child owner's keys", async () => {
    let bus: EventBus;
    @On("child")
    class Child {
      *handle() {
        return (yield* Farewell).text;
      }
    }
    @On("parent")
    class Parent {
      *handle(context: EventContext) {
        return yield* bus.dispatchOwnedChild(
          "child",
          [Child as HandlerClass],
          context,
          (store) => ({ input: "child", store, result: undefined }),
        );
      }
    }
    @Module()
    @UseLayer({ token: Farewell, use: { text: "bye" } })
    @UseEvents({ handlers: [Child] })
    class Others {}
    @Module()
    @UseEvents({ handlers: [Parent] })
    class Parents {}
    @Module()
    @UseModule(Others)
    @UseModule(Parents)
    class Root {}
    await withApp(Root, async (_app, running) => {
      bus = running;
      await expect(Effect.runPromise(bus.dispatchEffect("parent"))).resolves.toBe("bye");
    });
  });

  it("hides a caller's private key from a handler of another module", async () => {
    let bus: EventBus;
    @On("inner")
    class Inner {
      *handle() {
        return `${(yield* Farewell).text}:${(yield* Secret).code}`;
      }
    }
    @On("outer")
    class Outer {
      *handle() {
        const mine = (yield* Secret).code;
        const exit = yield* Effect.exit(bus.dispatchEffect("inner"));
        return { mine, failure: Exit.isFailure(exit) ? String(Cause.squash(exit.cause)) : "" };
      }
    }
    @Module()
    @UseLayer({ token: Farewell, use: { text: "bye" } })
    @UseEvents({ handlers: [Inner] })
    class Other {}
    @Module()
    @UseLayer({ token: Secret, use: { code: "psst" } })
    @UseEvents({ handlers: [Outer] })
    class Own {}
    @Module()
    @UseModule(Own)
    @UseModule(Other)
    class Root {}
    await withApp(Root, async (_app, running) => {
      bus = running;
      // The child reads its own module's key and still cannot read the caller's.
      await expect(Effect.runPromise(bus.dispatchEffect("outer"))).resolves.toEqual({
        mine: "psst",
        failure: expect.stringContaining("Secret") as unknown,
      });
      await expect(Effect.runPromise(bus.dispatchEffect("inner"))).rejects.toThrow(/Secret/);
    });
  });

  it("hides a caller's private key from a module that owns no key", async () => {
    let bus: EventBus;
    const seen: unknown[] = [];
    @On("inner")
    class Inner {
      *handle() {
        seen.push(yield* Effect.serviceOption(Secret));
      }
    }
    @On("outer")
    class Outer {
      *handle() {
        yield* bus.dispatchEffect("inner");
        return (yield* Secret).code;
      }
    }
    @Module()
    @UseEvents({ handlers: [Inner] })
    class Other {}
    @Module()
    @UseLayer({ token: Secret, use: { code: "psst" } })
    @UseEvents({ handlers: [Outer] })
    class Own {}
    @Module()
    @UseModule(Own)
    @UseModule(Other)
    class Root {}
    await withApp(Root, async (_app, running) => {
      bus = running;
      await expect(Effect.runPromise(bus.dispatchEffect("outer"))).resolves.toBe("psst");
      expect(seen).toEqual([Option.none()]);
    });
  });

  it("does not leave the owner's keys in the caller's context", async () => {
    @On("hello")
    class Hello {
      *handle() {
        return (yield* Greeting).text;
      }
    }
    @Module()
    @UseLayer({ token: Greeting, use: { text: "hi" } })
    @UseEvents({ handlers: [Hello] })
    class Greetings {}
    await withApp(Greetings, async (_app, bus) => {
      const leaked = await Effect.runPromise(
        Effect.gen(function* () {
          yield* bus.dispatchEffect("hello");
          return yield* Effect.serviceOption(Greeting);
        }),
      );
      expect(leaked).toEqual(Option.none());
    });
  });

  it("passes caller-provided services and logging through a nested dispatch unchanged", async () => {
    const lines: string[] = [];
    const logger = Logger.make(({ message }) => {
      lines.push(String(message));
    });
    let bus: EventBus;
    @On("inner")
    class Inner {
      *handle() {
        const settings = yield* serviceKey(ConfigService, this);
        yield* Effect.logInfo("from inner");
        return { name: settings.app.app?.name, caller: (yield* Caller).id };
      }
    }
    facts(Inner, ConfigService);
    @On("outer")
    class Outer {
      *handle() {
        return yield* bus.dispatchEffect("inner");
      }
    }
    @Module()
    @UseEvents({ handlers: [Inner] })
    class Others {}
    @Module()
    @UseLayer({ token: Greeting, use: { text: "hi" } })
    @UseEvents({ handlers: [Outer] })
    class Greetings {}
    @Module()
    @UseModule(Greetings)
    @UseModule(Others)
    class Root {}
    await withApp(
      Root,
      async (_app, running) => {
        bus = running;
        const provided = (effect: Effect.Effect<unknown, unknown>) =>
          effect.pipe(
            Effect.provideService(Caller, { id: "caller" }),
            Effect.provideService(Logger.CurrentLoggers, new Set([logger])),
          );
        const expected = { name: "owner-context", caller: "caller" };
        await expect(Effect.runPromise(provided(bus.dispatchEffect("inner")))).resolves.toEqual(
          expected,
        );
        await expect(Effect.runPromise(provided(bus.dispatchEffect("outer")))).resolves.toEqual(
          expected,
        );
        expect(lines.filter((line) => line.includes("from inner"))).toHaveLength(2);
      },
      { app: { name: "owner-context" } },
    );
  });

  it("keeps request providers, budgets and Effect keys working in one dispatch", async () => {
    class Work {
      static count = 0;
      readonly id = ++Work.count;
    }
    class Reader {
      *read() {
        return yield* serviceKey(Work, this);
      }
    }
    facts(Reader, Work);
    const readWork = (reader: Reader) => invoke(() => reader.read());
    const seen: unknown[] = [];
    @On("slow")
    class Slow {
      *handle() {
        seen.push(yield* readWork(yield* serviceKey(Reader, this)));
        seen.push((yield* Greeting).text);
        return yield* Effect.never;
      }
    }
    facts(Slow, Reader);
    @Module()
    @UseLayer({
      token: Work,
      lifetime: "request",
      *use() {
        return new Work();
      },
    })
    @UseLayer({ token: Greeting, use: { text: "hi" } })
    @UseLayer(Reader)
    @UseEvents({ handlers: [Slow] })
    class Root {}
    await withApp(Root, async (_app, bus) => {
      await expect(
        Effect.runPromise(bus.dispatchEffect("slow", { timeout: "20 millis" })),
      ).rejects.toMatchObject({ _tag: "EventTimeoutError", event: "slow" });
      expect(seen).toEqual([expect.any(Work), "hi"]);
    });
  });

  it("lets a caller's provided value override the owner's service for a nested dispatch", async () => {
    let bus: EventBus;
    @On("inner")
    class Inner {
      *handle() {
        return (yield* Greeting).text;
      }
    }
    @On("outer")
    class Outer {
      *handle() {
        return yield* Effect.provideService(bus.dispatchEffect("inner"), Greeting, {
          text: "override",
        });
      }
    }
    @Module()
    @UseLayer({ token: Greeting, use: { text: "hi" } })
    @UseEvents({ handlers: [Inner, Outer] })
    class Greetings {}
    await withApp(Greetings, async (_app, running) => {
      bus = running;
      await expect(Effect.runPromise(bus.dispatchEffect("inner"))).resolves.toBe("hi");
      await expect(Effect.runPromise(bus.dispatchEffect("outer"))).resolves.toBe("override");
    });
  });

  it("copies nothing for a context that already holds every readable key and none hidden", async () => {
    @On("hello")
    class Hello {
      *handle() {
        return (yield* Greeting).text;
      }
    }
    @Module()
    @UseLayer({ token: Farewell, use: { text: "bye" } })
    @UseLayer({ token: Greeting, use: { text: "hi" } })
    @UseEvents({ handlers: [Hello] })
    class Greetings {}
    @Module()
    @UseLayer({ token: Secret, use: { code: "psst" } })
    class Hidden {}
    @Module()
    class Alone {}
    @Module()
    @UseModule(Greetings)
    @UseModule(Hidden)
    @UseModule(Alone)
    class Root {}
    await withApp(Root, async (app) => {
      const contexts = app.get(ModuleEffectContext);
      // Every key `Greetings` can read is present, and no hidden key is: no copy.
      const complete = Context.make(Greeting, { text: "x" }).pipe(
        Context.add(Farewell, { text: "y" }),
      );
      expect(contexts.project(Greetings, complete)).toBeUndefined();
      // `Alone` reads nothing; an empty context has nothing to hide: no copy, but it stays affected.
      expect(contexts.affects(Alone)).toBe(true);
      expect(contexts.project(Alone, Context.empty())).toBeUndefined();
      // A readable key is added, and the key of a module `Greetings` cannot see is removed.
      const partial = Context.make(Greeting, { text: "x" }).pipe(
        Context.add(Secret, { code: "leak" }),
      );
      const projected = contexts.project(Greetings, partial)!;
      expect([...projected.mapUnsafe.keys()].sort()).toEqual(["test/Farewell", "test/Greeting"]);
      expect([...contexts.project(Alone, partial)!.mapUnsafe.keys()]).toEqual([]);
    });
  });

  it("runs an error handler in its own module's context", async () => {
    const seen: string[] = [];
    @On("failing")
    class Failing {
      handle() {
        throw new Error("boom");
      }
    }
    @OnError(Error)
    class Report {
      *handle() {
        seen.push((yield* Greeting).text);
      }
    }
    @Module()
    @UseLayer({ token: Greeting, use: { text: "hi" } })
    @UseEvents({ handlers: [Failing], errorHandlers: [Report] })
    class Greetings {}
    await withApp(Greetings, async (_app, bus) => {
      await expect(bus.dispatch("failing")).rejects.toThrow("boom");
      expect(seen).toEqual(["hi"]);
    });
  });
});
