import { createModuleRuntime, createToken } from "@effex/core";
import { EventBus } from "@effex/events";
import { Cause, Effect, Exit, Fiber, Schedule } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect, it } from "@effect/vitest";
import { dispatchMessage } from "../src/events/dispatch-message.js";
import type { MessagingAdapter, MessagingClient, MessagingRecord } from "../src/index.js";

function fixture(failures: number, kind: "failure" | "defect" | "interrupt" = "failure") {
  const failure = new Error("dispatch failed");
  const attempts: Schedule.Metadata[] = [];
  let decodes = 0;
  class Handler {
    handle() {
      return Effect.gen(function* () {
        attempts.push(yield* Schedule.CurrentMetadata);
        if (kind === "defect") {
          return yield* Effect.die(failure);
        }
        if (kind === "interrupt") {
          return yield* Effect.interrupt;
        }
        if (attempts.length <= failures) {
          return yield* Effect.fail(failure);
        }
      });
    }
  }
  class Root {}
  const event = Symbol("order");
  const bus = new EventBus(
    new Map([[event, { handler: new Handler(), before: [], after: [] }]]),
    createModuleRuntime().lifecycle,
    Root,
    new Map([[Handler, { event, matcher: { kind: "text", text: "order" } }]]),
  );
  const dispatch = dispatchMessage(bus, Root, {
    handlers: [Handler],
    adapter: createToken<MessagingAdapter>("retry/adapter"),
    client: createToken<MessagingClient>("retry/client"),
    codec: {
      encode: () => null,
      decode: () => {
        decodes++;
        return "order";
      },
    },
  });
  const record: MessagingRecord = { destination: "orders", value: null };
  return {
    attempts,
    decodes: () => decodes,
    failure,
    run: dispatch(record),
  };
}

describe("message dispatch retries", () => {
  for (const kind of ["defect", "interrupt"] as const) {
    it.effect(`does not retry ${kind}`, () =>
      Effect.gen(function* () {
        const test = fixture(4, kind);
        const exit = yield* Effect.exit(test.run);
        expect(Exit.isFailure(exit)).toBe(true);
        if (Exit.isFailure(exit)) {
          if (kind === "interrupt") {
            expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
          } else {
            expect(Cause.squash(exit.cause)).toBe(test.failure);
          }
        }
        expect(test.attempts).toHaveLength(1);
        expect(test.decodes()).toBe(1);
      }),
    );
  }

  for (const failures of [0, 3, 4]) {
    it.effect(`retains schedule metadata and backoff with ${failures} failures`, () =>
      Effect.gen(function* () {
        const test = fixture(failures);
        const outer = { ...Schedule.CurrentMetadata.defaultValue(), attempt: 99 };
        const fiber = yield* test.run.pipe(
          Effect.provideService(Schedule.CurrentMetadata, outer),
          Effect.forkChild({ startImmediately: true }),
        );
        yield* TestClock.adjust("1 millis");
        expect(test.attempts).toHaveLength(1);
        expect(test.attempts[0]).toBe(Schedule.CurrentMetadata.defaultValue());
        yield* TestClock.adjust("2 seconds");
        const result = yield* Fiber.join(fiber).pipe(Effect.result);
        if (failures === 4) {
          expect(result).toMatchObject({ _tag: "Failure", failure: test.failure });
        } else {
          expect(result._tag).toBe("Success");
        }
        expect(test.attempts.map((metadata) => metadata.attempt)).toEqual(
          failures === 0 ? [0] : [0, 1, 2, 3],
        );
        for (const metadata of test.attempts.slice(1)) {
          expect(metadata.input).toBe(test.failure);
          expect(metadata.duration).toBeDefined();
        }
        expect(test.decodes()).toBe(1);
      }),
    );
  }
});
