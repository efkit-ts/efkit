import { createModuleApplication } from "@efkit/app";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { createChainHandler } from "@efkit/events/chain";
import { Deferred, Effect, Fiber } from "effect";
import { expect, it } from "vitest";
import type { EventContext } from "../src/index.js";
import { EventBus, EventModule, On } from "../src/index.js";

class Start {
  handle(context: EventContext<string>) {
    return context.input.length;
  }
}

class Seed {
  readonly offset = 2;
}

class AddOffset {
  constructor(private readonly seed: Seed) {}

  async handle(count: number) {
    return { count: count + this.seed.offset };
  }
}

class Finish {
  *handle(input: { count: number }) {
    yield* Effect.void;
    return String(input.count);
  }
}

const steps = [Start, AddOffset, Finish] as const;
const Chain = createChainHandler(...steps);
On("chain")(Chain);

@Module()
@UseLayer(Start)
@UseLayer(Seed)
@UseLayer({
  token: AddOffset,
  *use() {
    return new AddOffset(yield* serviceKey(Seed));
  },
})
@UseLayer(Finish)
@UseModule(EventModule.configure(() => ({ handlers: [Chain] })), { shared: true })
class Root {}

it("injects steps and forwards values in order through one registered event", async () => {
  const result = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const app = yield* createModuleApplication(Root);
        return yield* app.get(EventBus).dispatchEffect("chain");
      }),
    ),
  );
  expect(result).toBe("7");
});

it("rejects a malformed factory step before dispatch", async () => {
  class Invalid {
    handle() {}
  }
  const Handler = createChainHandler(Invalid);
  On("invalid")(Handler);

  @Module()
  @UseLayer({
    token: Invalid,
    *use() {
      return {} as Invalid;
    },
  })
  @UseModule(EventModule.configure(() => ({ handlers: [Handler] })), { shared: true })
  class InvalidRoot {}

  await expect(
    Effect.runPromise(Effect.scoped(createModuleApplication(InvalidRoot))),
  ).rejects.toThrow("Invalid must provide a handle method");
});

it("runs repeated step tokens in their declared order", async () => {
  const calls: string[] = [];
  class First {
    handle() {
      calls.push("first");
      return 0;
    }
  }
  class Repeat {
    handle(value: number) {
      calls.push("repeat");
      return value + 1;
    }
  }
  const Handler = createChainHandler(First, Repeat, Repeat);
  On("repeated")(Handler);

  @Module()
  @UseLayer(First)
  @UseLayer(Repeat)
  @UseModule(EventModule.configure(() => ({ handlers: [Handler] })), { shared: true })
  class RepeatedRoot {}

  const result = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const app = yield* createModuleApplication(RepeatedRoot);
        return yield* app.get(EventBus).dispatchEffect("repeated");
      }),
    ),
  );
  expect(result).toBe(2);
  expect(calls).toEqual(["first", "repeat", "repeat"]);
});

function checkChainTypes(
  handler: InstanceType<typeof Chain>,
  context: EventContext<string>,
): Effect.Effect<string, unknown, unknown> {
  // @ts-expect-error Start returns a number, not the object Finish accepts.
  createChainHandler(Start, Finish);
  // @ts-expect-error Start cannot read a number as its next event context.
  createChainHandler(Start, Start);
  // @ts-expect-error The first step receives an event context, not a number.
  createChainHandler(AddOffset, Finish);
  // @ts-expect-error An array must be spread; it is not itself a step.
  createChainHandler(steps);
  // @ts-expect-error A chain must have a step.
  createChainHandler();
  return handler.handle(context);
}
void checkChainTypes;

function checkUnsafeHandoffs(
  union: new () => { handle(): Promise<number | string> },
  unchecked: new () => { handle(): ReturnType<typeof JSON.parse> },
  chosen: typeof AddOffset | typeof Finish,
  rest: (typeof Start | typeof AddOffset | typeof Finish)[],
) {
  // @ts-expect-error Not every result from union can be passed to AddOffset.
  createChainHandler(union, AddOffset);
  // @ts-expect-error An any result would bypass the handoff check.
  createChainHandler(unchecked, AddOffset);
  // @ts-expect-error A number must be accepted by both possible next steps.
  createChainHandler(Start, chosen);
  // @ts-expect-error A widened array has no statically known order.
  createChainHandler(Start, ...rest);
}
void checkUnsafeHandoffs;

it("propagates the original failure, skips later steps, and closes the shared scope", async () => {
  const calls: string[] = [];
  const failure = new Error("step failed");
  class Acquire {
    handle() {
      return Effect.acquireRelease(Effect.succeed(1), () =>
        Effect.sync(() => {
          calls.push("closed");
        }),
      );
    }
  }
  class Fail {
    handle(input: number) {
      calls.push(String(input));
      throw failure;
    }
  }
  class Unreachable {
    handle() {
      calls.push("unreachable");
    }
  }
  const Handler = createChainHandler(Acquire, Fail, Unreachable);
  On("fail")(Handler);

  @Module()
  @UseLayer(Acquire)
  @UseLayer(Fail)
  @UseLayer(Unreachable)
  @UseModule(EventModule.configure(() => ({ handlers: [Handler] })), { shared: true })
  class FailureRoot {}

  await expect(
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(FailureRoot);
          return yield* app.get(EventBus).dispatchEffect("fail");
        }),
      ),
    ),
  ).rejects.toBe(failure);
  expect(calls).toEqual(["1", "closed"]);
});

it("keeps all steps in the event fiber so interruption skips the rest and releases resources", async () => {
  const started = Deferred.makeUnsafe<void>();
  const calls: string[] = [];
  class Block {
    handle() {
      return Effect.acquireRelease(Deferred.succeed(started, undefined), () =>
        Effect.sync(() => {
          calls.push("closed");
        }),
      ).pipe(Effect.andThen(Effect.never));
    }
  }
  class Unreachable {
    handle() {
      calls.push("unreachable");
    }
  }
  const Handler = createChainHandler(Block, Unreachable);
  On("block")(Handler);

  @Module()
  @UseLayer(Block)
  @UseLayer(Unreachable)
  @UseModule(EventModule.configure(() => ({ handlers: [Handler] })), { shared: true })
  class CancellationRoot {}

  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const app = yield* createModuleApplication(CancellationRoot);
        const fiber = yield* Effect.forkScoped(app.get(EventBus).dispatchEffect("block"));
        yield* Deferred.await(started);
        yield* Fiber.interrupt(fiber);
      }),
    ),
  );
  expect(calls).toEqual(["closed"]);
});
