import { describe, expect, it } from "@effect/vitest";
import { createModuleRuntime, createToken } from "@effex/core";
import { EventBus } from "@effex/events";
import { Cause, Effect, Exit, Schedule } from "effect";
import type { MessagingAdapter, MessagingClient, MessagingRecord } from "../src/index.js";
import { dispatchMessage } from "../src/events/dispatch-message.js";

function fixture(kind: "failure" | "defect" | "interrupt" | "success") {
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
        if (kind === "failure") {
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
        return { eventName: "order" };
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

describe("message dispatch failure boundary", () => {
  for (const kind of ["failure", "defect", "interrupt", "success"] as const) {
    it.effect(`dispatches ${kind} once without replacing the caller's schedule metadata`, () =>
      Effect.gen(function* () {
        const test = fixture(kind);
        const outer = { ...Schedule.CurrentMetadata.defaultValue(), attempt: 99 };
        const exit = yield* Effect.exit(
          test.run.pipe(Effect.provideService(Schedule.CurrentMetadata, outer)),
        );
        expect(Exit.isFailure(exit)).toBe(kind !== "success");
        if (Exit.isFailure(exit)) {
          if (kind === "interrupt") {
            expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
          } else {
            expect(Cause.squash(exit.cause)).toBe(test.failure);
          }
        }
        expect(test.attempts).toHaveLength(1);
        expect(test.attempts[0]).toBe(outer);
        expect(test.decodes()).toBe(1);
      }),
    );
  }
});
