import {
  EventTimeoutError,
  Middleware,
  On,
  OnError,
  OnStage,
  type EventContext,
  type EventErrorContext,
  type EventLifecycle,
} from "@efkit/event-bus";
import { Cause, Duration, Effect } from "effect";
import { describe, expect, it } from "vitest";
import { createEventBus } from "../src/index.js";

const Lifecycle = {
  before: ["validate"],
  after: ["result"],
} as const satisfies EventLifecycle;

describe("createEventBus", () => {
  it("builds a bus from handlers and explicit middleware without EventModule or an application", async () => {
    const seen: string[] = [];
    @Middleware()
    class Auth {
      @OnStage(Lifecycle, "validate")
      authenticate() {
        seen.push("auth");
      }
      @OnStage(Lifecycle, "result")
      finish(context: EventContext) {
        context.result = `${String(context.result)}:auth`;
        seen.push("auth:after");
      }
    }
    @Middleware()
    class Response {
      @OnStage(Lifecycle, "validate")
      prepare() {
        seen.push("response");
      }
      @OnStage(Lifecycle, "result")
      finish(context: EventContext) {
        context.result = `${String(context.result)}:response`;
        seen.push("response:after");
      }
    }
    @On("ui:call")
    class Call {
      handle() {
        seen.push("handle");
        return "ok";
      }
    }
    const bus = createEventBus(Lifecycle, {
      handlers: [Call],
      middleware: [Auth, Response],
    });
    await expect(bus.dispatch("ui:call")).resolves.toBe("ok:auth:response");
    expect(seen).toEqual(["auth", "response", "handle", "auth:after", "response:after"]);
    await bus.close();
  });

  it("runs error handlers and applies timeout budgets", async () => {
    class Failure extends Error {}
    const seen: string[] = [];
    @On("ui:fail")
    class Fail {
      handle() {
        throw new Failure("failed");
      }
    }
    @OnError(Failure)
    class OnFailure {
      handle(context: EventErrorContext) {
        seen.push((Cause.squash(context.cause) as Failure).message);
      }
    }
    const errors = createEventBus(Lifecycle, {
      handlers: [Fail],
      errorHandlers: [OnFailure],
    });
    await expect(errors.dispatch("ui:fail")).rejects.toBeInstanceOf(Failure);
    expect(seen).toEqual(["failed"]);
    await errors.close();

    @On("ui:slow")
    class Slow {
      handle() {
        return Effect.sleep(Duration.millis(50)).pipe(Effect.as("done"));
      }
    }
    const timed = createEventBus(Lifecycle, { handlers: [Slow], timeout: Duration.millis(5) });
    await expect(timed.dispatch("ui:slow")).rejects.toBeInstanceOf(EventTimeoutError);
    await timed.close();
  });

  it("stops, drains and closes, and keeps multiple clients isolated", async () => {
    @Middleware()
    class Counter {
      #count = 0;
      @OnStage(Lifecycle, "result")
      count(context: EventContext) {
        this.#count += 1;
        context.result = `${String(context.result)}:${this.#count}`;
      }
    }
    @On("ui:count")
    class Count {
      #count = 0;
      handle() {
        this.#count += 1;
        return this.#count;
      }
    }
    const first = createEventBus(Lifecycle, { handlers: [Count], middleware: [Counter] });
    const second = createEventBus(Lifecycle, { handlers: [Count], middleware: [Counter] });
    await expect(first.dispatch("ui:count")).resolves.toBe("1:1");
    await expect(second.dispatch("ui:count")).resolves.toBe("1:1");
    first.stop();
    await expect(first.dispatch("ui:count")).rejects.toThrow("EventBus is shut down");
    await expect(second.dispatch("ui:count")).resolves.toBe("2:2");
    await first.close();
    await second.close();
  });

  it("drains in-flight work on close", async () => {
    let enter!: () => void;
    let finish!: () => void;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    @On("ui:wait")
    class Wait {
      async handle() {
        enter();
        await gate;
        return "done";
      }
    }
    const bus = createEventBus(Lifecycle, { handlers: [Wait] });
    const pending = bus.dispatch("ui:wait");
    await entered;
    const closing = bus.close();
    finish();
    await expect(pending).resolves.toBe("done");
    await expect(closing).resolves.toBeUndefined();
  });
});
