import { createModuleRuntime } from "@effex/core";
import { CurrentLifecycleContext } from "@effex/core/runtime";
import { Cause, Effect, Exit } from "effect";
import { expect, it } from "vitest";
import type { EventContext } from "../src/index.js";
import { EventBus } from "../src/index.js";

interface RequestContext extends EventContext<string> {
  readonly requestId: string;
  shared?: object;
}

interface RouteContext extends RequestContext {
  readonly route: string;
}

it("inherits event context without sharing stores and releases the route before the response", async () => {
  const bus = new EventBus(new Map(), createModuleRuntime().lifecycle);
  let parent: RequestContext | undefined;
  let child: RouteContext | undefined;
  const calls: string[] = [];
  const route = bus.prepareEvent<RouteContext>(
    Symbol("Route"),
    {
      before: [
        {
          name: "validate",
          hooks: [
            (context) => {
              child = context;
              calls.push("validate");
              expect(context.shared).toBe(parent?.shared);
              expect(context.parent).toBe(parent);
              expect(Object.getPrototypeOf(context)).toBe(parent);
              expect(context.store).not.toBe(parent?.store);
              expect(context.metadata.causationId).toBe(parent?.metadata.invocationId);
              expect(context.metadata.correlationId).toBe("workflow");
              return Effect.addFinalizer(() =>
                Effect.sync(() => {
                  calls.push("route.cleanup");
                }),
              );
            },
          ],
        },
      ],
      handler: {
        handle(context) {
          calls.push("route");
          context.store.set(Symbol.for("test-child"), 1);
          return `${context.requestId}:${context.route}`;
        },
      },
      after: [
        {
          name: "result",
          hooks: [
            (context) => {
              if (typeof context.result !== "string") {
                throw new TypeError("Expected route result text");
              }
              context.result = `${context.result}!`;
              calls.push("result");
            },
          ],
        },
      ],
    },
    { source: "test" },
  );
  const request = bus.prepareEvent<RequestContext>(
    Symbol("Request"),
    {
      before: [
        {
          name: "request",
          hooks: [
            (context) => {
              parent = context;
              context.shared = {};
              calls.push("request");
            },
          ],
        },
      ],
      handler: {
        handle(context) {
          return Effect.gen(function* () {
            expect(yield* CurrentLifecycleContext).toBe(context);
            const output = yield* route((store) => ({
              input: "route input",
              requestId: context.requestId,
              route: "/example",
              store,
              result: undefined,
            }));
            expect(context.store.has(Symbol.for("test-child"))).toBe(false);
            return output;
          });
        },
      },
      after: [
        {
          name: "response",
          hooks: [
            () => {
              calls.push("response");
            },
          ],
        },
      ],
    },
    { source: "test", correlationId: "workflow" },
  );
  const result = await Effect.runPromise(
    request((store) => ({
      input: "request input",
      requestId: "req-1",
      store,
      result: undefined,
    })),
  );
  expect(result).toBe("req-1:/example!");
  expect(calls).toEqual(["request", "validate", "route", "result", "route.cleanup", "response"]);
  expect(parent?.input).toBe("request input");
  expect(parent?.metadata.invocationId).not.toBe(child?.metadata.invocationId);
});

it("isolates overlapping event contexts and propagates cleanup failures", async () => {
  const bus = new EventBus(new Map(), createModuleRuntime().lifecycle);
  const contexts: EventContext<string>[] = [];
  const failure = new Error("failed cleanup");
  const dispatch = bus.prepareEvent<EventContext<string>>(Symbol("Operation"), {
    before: [],
    handler: {
      handle(context) {
        contexts.push(context);
        return Effect.andThen(
          Effect.addFinalizer(() => (context.input === "bad" ? Effect.die(failure) : Effect.void)),
          Effect.succeed(context.input),
        );
      },
    },
    after: [],
  });
  const runs = ["good", "bad"].map((input) =>
    Effect.exit(dispatch((store) => ({ input, store, result: undefined }))),
  );
  const [good, bad] = await Effect.runPromise(Effect.all(runs, { concurrency: "unbounded" }));
  expect(good).toEqual(Exit.succeed("good"));
  expect(bad && Exit.isFailure(bad) && Cause.squash(bad.cause)).toBe(failure);
  expect(contexts[0]?.parent).toBeUndefined();
  expect(contexts[1]?.parent).toBeUndefined();
  expect(contexts[0]?.store).not.toBe(contexts[1]?.store);
});
