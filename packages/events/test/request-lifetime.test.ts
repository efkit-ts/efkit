import type { Token } from "@efkit/core/contracts";
import { bootstrap } from "@efkit/app/host";
import { invoke, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { Deferred, Effect, Exit, Fiber } from "effect";
import { describe, expect, it } from "vitest";
import type { HandlerClass } from "../src/index.js";
import { EventBus, EventModule, On } from "../src/index.js";

/** The `serviceKey` fact the compiler emits for a class and its tokens. */
function facts(target: object, ...tokens: readonly Token[]) {
  Object.defineProperty(target, Symbol.for("efkit:service-dependencies"), {
    value: Object.freeze({ dependencies: () => tokens }),
  });
}

class Work {
  static count = 0;
  readonly id = ++Work.count;
}

/** A singleton whose method reads the request provider the way a compiled class does. */
class Reader {
  *read() {
    return yield* serviceKey(Work, this);
  }
}
facts(Reader, Work);

/** A handler that reads the request value through `Reader`, records it, then runs `after`. */
function reading(event: string, seen: unknown[], after?: () => Effect.Effect<void>) {
  @On(event)
  class Handler {
    *handle() {
      seen.push(yield* read(yield* serviceKey(Reader, this)));
      if (after) {
        yield* after();
      }
    }
  }
  facts(Handler, Reader);
  return Handler;
}

function read(reader: Reader) {
  return invoke(() => reader.read());
}

/** An application whose request `Work` comes from `use` and is disposed by `dispose`. */
function application(
  handlers: readonly HandlerClass[],
  use: () => Work,
  dispose?: (value: Work) => void,
) {
  @Module()
  @UseLayer({
    token: Work,
    lifetime: "request",
    ...(dispose ? { dispose } : {}),
    *use() {
      return use();
    },
  })
  @UseLayer(Reader)
  @UseModule(EventModule.configure({ handlers }))
  class Root {}
  return Root;
}

describe("request lifetime through the EventBus", () => {
  it("shares one request value across a dispatch and its child dispatch", async () => {
    const seen: unknown[] = [];
    let bus: EventBus;
    const Reserve = reading("reserve", seen);
    @On("place")
    class Place {
      *handle() {
        const reader = yield* serviceKey(Reader, this);
        seen.push(yield* read(reader));
        yield* bus.dispatchEffect("reserve");
        seen.push(yield* read(reader));
      }
    }
    facts(Place, Reader);
    const app = await bootstrap(application([Place, Reserve], () => new Work()));
    try {
      bus = app.get(EventBus);
      await Effect.runPromise(bus.dispatchEffect("place"));
      expect(seen).toHaveLength(3);
      expect(seen[1]).toBe(seen[0]);
      expect(seen[2]).toBe(seen[0]);
      await Effect.runPromise(bus.dispatchEffect("reserve"));
      expect(seen[3]).not.toBe(seen[0]);
    } finally {
      await app.shutdown();
    }
  });

  it("gives sequential and concurrent dispatches their own request values", async () => {
    const seen: unknown[] = [];
    const Reserve = reading("reserve", seen);
    const app = await bootstrap(application([Reserve], () => new Work()));
    try {
      const bus = app.get(EventBus);
      await Effect.runPromise(bus.dispatchEffect("reserve"));
      await Effect.runPromise(bus.dispatchEffect("reserve"));
      expect(seen[0]).not.toBe(seen[1]);
      await Effect.runPromise(
        Effect.all([bus.dispatchEffect("reserve"), bus.dispatchEffect("reserve")], {
          concurrency: "unbounded",
        }),
      );
      expect(seen[2]).not.toBe(seen[3]);
    } finally {
      await app.shutdown();
    }
  });

  it("disposes the request value before the dispatch resolves, after success and after a failure", async () => {
    const disposed: unknown[] = [];
    const seen: unknown[] = [];
    const Reserve = reading("reserve", seen);
    @On("failing")
    class Failing {
      *handle() {
        seen.push(yield* read(yield* serviceKey(Reader, this)));
        return yield* Effect.fail("handler failed");
      }
    }
    facts(Failing, Reader);
    const app = await bootstrap(
      application(
        [Reserve, Failing],
        () => new Work(),
        (value) => {
          disposed.push(value);
        },
      ),
    );
    try {
      const bus = app.get(EventBus);
      await Effect.runPromise(bus.dispatchEffect("reserve"));
      expect(disposed).toEqual([seen[0]]);
      const failed = await Effect.runPromiseExit(bus.dispatchEffect("failing"));
      expect(Exit.isFailure(failed)).toBe(true);
      expect(disposed).toEqual([seen[0], seen[1]]);
    } finally {
      await app.shutdown();
    }
  });

  it("disposes the request value when a running dispatch is interrupted", async () => {
    const disposed: unknown[] = [];
    const seen: unknown[] = [];
    const entered = Deferred.makeUnsafe<void>();
    const Waiting = reading("waiting", seen, () =>
      Effect.andThen(Deferred.succeed(entered, undefined), Effect.never),
    );
    const app = await bootstrap(
      application(
        [Waiting],
        () => new Work(),
        (value) => {
          disposed.push(value);
        },
      ),
    );
    try {
      const bus = app.get(EventBus);
      const fiber = Effect.runFork(bus.dispatchEffect("waiting"));
      await Effect.runPromise(Deferred.await(entered));
      await Effect.runPromise(Fiber.interrupt(fiber));
      expect(disposed).toEqual([seen[0]]);
    } finally {
      await app.shutdown();
    }
  });

  it("lets drain resolve only after the request cleanup of an in-flight dispatch", async () => {
    const events: string[] = [];
    const seen: unknown[] = [];
    const entered = Deferred.makeUnsafe<void>();
    const release = Deferred.makeUnsafe<void>();
    const Waiting = reading("waiting", seen, () =>
      Effect.andThen(
        Deferred.succeed(entered, undefined),
        Effect.andThen(Deferred.await(release), Effect.void),
      ),
    );
    const app = await bootstrap(
      application(
        [Waiting],
        () => new Work(),
        () => {
          events.push("disposed");
        },
      ),
    );
    try {
      const bus = app.get(EventBus);
      const fiber = Effect.runFork(bus.dispatchEffect("waiting"));
      await Effect.runPromise(Deferred.await(entered));
      let drained = false;
      const drained_ = bus.drain().then(() => {
        drained = true;
      });
      await Effect.runPromise(Effect.sleep("20 millis"));
      expect(drained).toBe(false);
      Deferred.doneUnsafe(release, Effect.void);
      await drained_;
      expect(events).toEqual(["disposed"]);
      await Effect.runPromise(Fiber.await(fiber));
    } finally {
      await app.shutdown();
    }
  });

  it("keeps a transient read by a request value until the top-level dispatch ends", async () => {
    const resources: string[] = [];
    let bus: EventBus;
    class Resource {}
    @Module()
    @UseLayer({
      token: Resource,
      lifetime: "transient",
      dispose: () => {
        resources.push("released");
      },
      *use() {
        resources.push("acquired");
        return new Resource();
      },
    })
    class ResourceModule {}
    const seen: unknown[] = [];
    const Reserve = reading("reserve", seen);
    @On("place")
    class Place {
      *handle() {
        const reader = yield* serviceKey(Reader, this);
        yield* bus.dispatchEffect("reserve");
        seen.push(yield* read(reader));
        expect(resources).toEqual(["acquired"]);
      }
    }
    facts(Place, Reader);
    @Module()
    @UseModule(ResourceModule)
    @UseLayer({
      token: Work,
      lifetime: "request",
      *use() {
        yield* serviceKey(Resource);
        return new Work();
      },
    })
    @UseLayer(Reader)
    @UseModule(EventModule.configure({ handlers: [Place, Reserve] }))
    class Root {}
    const app = await bootstrap(Root);
    try {
      bus = app.get(EventBus);
      await Effect.runPromise(bus.dispatchEffect("place"));
      expect(seen[1]).toBe(seen[0]);
      expect(resources).toEqual(["acquired", "released"]);
    } finally {
      await app.shutdown();
    }
  });
});
