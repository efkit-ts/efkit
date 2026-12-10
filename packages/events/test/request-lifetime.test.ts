import type { ModuleContext } from "@efkit/core";
import type { Token } from "@efkit/core/contracts";
import { createApplication } from "@efkit/app";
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
  body: (bus: EventBus) => Effect.Effect<void, unknown>,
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
  class Root {
    // Startup hooks have no ambient operation, so every dispatch in `body` is its own
    // top-level operation.
    onStartupStart(module: ModuleContext) {
      return body(module.get(EventBus));
    }
  }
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
    await Effect.runPromise(
      createApplication(
        application(
          [Place, Reserve],
          () => new Work(),
          (running) =>
            Effect.gen(function* () {
              bus = running;
              yield* bus.dispatchEffect("place");
              expect(seen).toHaveLength(3);
              expect(seen[1]).toBe(seen[0]);
              expect(seen[2]).toBe(seen[0]);
              yield* bus.dispatchEffect("reserve");
              expect(seen[3]).not.toBe(seen[0]);
            }),
        ),
      ),
    );
  });

  it("gives sequential and concurrent dispatches their own request values", async () => {
    const seen: unknown[] = [];
    const Reserve = reading("reserve", seen);
    await Effect.runPromise(
      createApplication(
        application(
          [Reserve],
          () => new Work(),
          (bus) =>
            Effect.gen(function* () {
              yield* bus.dispatchEffect("reserve");
              yield* bus.dispatchEffect("reserve");
              expect(seen[0]).not.toBe(seen[1]);
              yield* Effect.all([bus.dispatchEffect("reserve"), bus.dispatchEffect("reserve")], {
                concurrency: "unbounded",
              });
              expect(seen[2]).not.toBe(seen[3]);
            }),
        ),
      ),
    );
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
    await Effect.runPromise(
      createApplication(
        application(
          [Reserve, Failing],
          () => new Work(),
          (bus) =>
            Effect.gen(function* () {
              yield* bus.dispatchEffect("reserve");
              expect(disposed).toEqual([seen[0]]);
              const failed = yield* Effect.exit(bus.dispatchEffect("failing"));
              expect(Exit.isFailure(failed)).toBe(true);
              expect(disposed).toEqual([seen[0], seen[1]]);
            }),
          (value) => {
            disposed.push(value);
          },
        ),
      ),
    );
  });

  it("disposes the request value when a running dispatch is interrupted", async () => {
    const disposed: unknown[] = [];
    const seen: unknown[] = [];
    const entered = Deferred.makeUnsafe<void>();
    const Waiting = reading("waiting", seen, () =>
      Effect.andThen(Deferred.succeed(entered, undefined), Effect.never),
    );
    await Effect.runPromise(
      createApplication(
        application(
          [Waiting],
          () => new Work(),
          (bus) =>
            Effect.scoped(
              Effect.gen(function* () {
                const fiber = yield* Effect.forkScoped(bus.dispatchEffect("waiting"));
                yield* Deferred.await(entered);
                yield* Fiber.interrupt(fiber);
                expect(disposed).toEqual([seen[0]]);
              }),
            ),
          (value) => {
            disposed.push(value);
          },
        ),
      ),
    );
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
    await Effect.runPromise(
      createApplication(
        application(
          [Waiting],
          () => new Work(),
          (bus) =>
            Effect.scoped(
              Effect.gen(function* () {
                const fiber = yield* Effect.forkScoped(bus.dispatchEffect("waiting"));
                yield* Deferred.await(entered);
                let drained = false;
                const drained_ = bus.drain().then(() => {
                  drained = true;
                });
                yield* Effect.sleep("20 millis");
                expect(drained).toBe(false);
                Deferred.doneUnsafe(release, Effect.void);
                yield* Effect.promise(() => drained_);
                expect(events).toEqual(["disposed"]);
                yield* Fiber.await(fiber);
              }),
            ),
          () => {
            events.push("disposed");
          },
        ),
      ),
    );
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
    class Root {
      *onStartupStart(module: ModuleContext) {
        bus = module.get(EventBus);
        yield* bus.dispatchEffect("place");
        expect(seen[1]).toBe(seen[0]);
        expect(resources).toEqual(["acquired", "released"]);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });
});
