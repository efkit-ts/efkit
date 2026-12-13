import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { Module } from "@efkit/core";
import { Effect, Schema } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { DispatcherContext, EventContext, EventErrorContext } from "../src/index.js";
import { Dispatcher, EventBus, On, OnError, UseDispatcher, UseEvents } from "../src/index.js";

const Input = Schema.Struct({ id: Schema.String });

describe("handler-based dispatch", () => {
  it("dispatches a handler with typed input and result without changing named events", async () => {
    const calls: string[] = [];

    class FindOrder {
      handle(context: DispatcherContext<typeof Input>) {
        calls.push(context.payload.id);
        return { id: context.payload.id };
      }
    }

    @On("legacy")
    class Legacy {
      handle(context: EventContext<string>) {
        return context.input;
      }
    }

    @Module()
    @UseEvents({ handlers: [Legacy] })
    @UseDispatcher({ handlers: [{ handler: FindOrder, schema: Input }] })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        const dispatcher = module.get(Dispatcher);
        const result = dispatcher.dispatch(FindOrder, { id: "one" });
        expectTypeOf(result).toEqualTypeOf<Promise<{ id: string }>>();
        expect(await result).toEqual({ id: "one" });

        const effect = dispatcher.dispatchEffect(FindOrder, { id: "two" });
        expectTypeOf(effect).toEqualTypeOf<Effect.Effect<{ id: string }, unknown>>();
        expect(calls).toEqual(["one"]);
        expect(await Effect.runPromise(effect)).toEqual({ id: "two" });
        expect(await bus.dispatch("legacy", { correlationId: "test" })).toBe("legacy");
        expect(calls).toEqual(["one", "two"]);

        const verifyTypes = () => {
          // @ts-expect-error The handler requires a string id.
          void dispatcher.dispatch(FindOrder, { id: 1 });
          // @ts-expect-error The handler requires a string id.
          const invalidEffect = dispatcher.dispatchEffect(FindOrder, { id: 1 });
          // @ts-expect-error Dispatch options are not a handler payload.
          void dispatcher.dispatch(FindOrder, { timeout: "1 second" });
          void invalidEffect;
        };
        void verifyTypes;
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("reports handler failures through configured error handlers and preserves the rejection", async () => {
    class Failure extends Error {}
    const failure = new Failure("failed");
    const reports: unknown[] = [];

    class FailingHandler {
      handle(_context: DispatcherContext<typeof Input>) {
        throw failure;
      }
    }

    @OnError(Failure)
    class ErrorReporter {
      handle(context: EventErrorContext) {
        reports.push(context.input);
      }
    }

    @Module()
    @UseDispatcher({
      handlers: [{ handler: FailingHandler, schema: Input }],
      errorHandlers: [ErrorReporter],
    })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const dispatcher = module.get(Dispatcher);
        await expect(dispatcher.dispatch(FailingHandler, { id: "x" })).rejects.toBe(failure);
        expect(reports).toEqual([failure]);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });
});
