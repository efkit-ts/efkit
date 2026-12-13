import type { EventErrorContext } from "@efkit/events";
import type { MessagingAdapter, MessagingRecord } from "@efkit/messaging";
import { createApplication } from "@efkit/app";
import { JsonMessageCodec } from "@efkit/client";
import { createToken, Module, UseLayer } from "@efkit/core";
import { MessageLifecycle, On, OnError } from "@efkit/events";
import { UseMessaging } from "@efkit/messaging";
import { RateLimit, UseRateLimiter } from "@efkit/rate-limit";
import { Cause, Deferred, Effect } from "effect";
import { RateLimiter } from "effect/persistence";
import { describe, expect, it } from "vitest";
import { runBackground } from "./run-background.js";

class MemoryAdapter implements MessagingAdapter {
  dispatch: ((record: MessagingRecord) => Effect.Effect<void, unknown>) | undefined;
  readonly acknowledgements: MessagingRecord[] = [];

  consume(dispatch: (record: MessagingRecord) => Effect.Effect<void, unknown>) {
    return Effect.acquireRelease(
      Effect.sync(() => {
        this.dispatch = dispatch;
        return Effect.never;
      }),
      () =>
        Effect.sync(() => {
          this.dispatch = undefined;
        }),
    );
  }

  deliver(record: MessagingRecord) {
    if (!this.dispatch) {
      throw new Error("Consumer not started");
    }
    return this.dispatch(record).pipe(
      Effect.tap(() => Effect.sync(() => this.acknowledgements.push(record))),
    );
  }
}

describe("messaging rate limits", () => {
  it("reports exhaustion and fails delivery without acknowledging it", async () => {
    const adapter = new MemoryAdapter();
    const Adapter = createToken<MessagingAdapter>("memory-messaging");
    const reports: EventErrorContext[] = [];
    const done = Deferred.makeUnsafe<void>();
    const first: MessagingRecord = {
      destination: "orders",
      value: new TextEncoder().encode(
        JSON.stringify({
          specversion: "1.0",
          id: "order-1",
          source: "orders:test",
          type: "com.efkit.messaging.order",
          time: "2026-12-09T08:42:00.000Z",
          data: {},
        }),
      ),
    };
    const second: MessagingRecord = { ...first };
    let runs = 0;
    @On("order")
    @RateLimit({
      lifecycle: MessageLifecycle,
      namespace: "messages",
      limit: 1,
      windowMs: 86_400_000,
      key: () => "one",
    })
    class Handler {
      handle() {
        runs++;
      }
    }
    @OnError(RateLimiter.RateLimiterError)
    class Report {
      handle(context: EventErrorContext) {
        reports.push(context);
      }
    }
    @Module()
    @UseRateLimiter()
    @UseLayer(Adapter, adapter)
    @UseMessaging({
      adapter: Adapter,
      codec: JsonMessageCodec,
      handlers: [Handler],
      errorHandlers: [Report],
    })
    class Root {
      onApplicationExecute() {
        return Effect.gen(function* () {
          yield* adapter.deliver(first);
          const error = yield* Effect.flip(adapter.deliver(second));
          expect(error).toBeInstanceOf(RateLimiter.RateLimiterError);
          expect((error as RateLimiter.RateLimiterError).reason).toBeInstanceOf(
            RateLimiter.RateLimitExceeded,
          );
          expect(reports).toHaveLength(1);
          expect(reports[0]?.step).toBe("message.dispatch");
          expect(reports[0]?.input).toBe(error);
          expect(Cause.squash(reports[0]!.cause)).toBe(error);
          expect(adapter.acknowledgements).toEqual([first]);
          expect(runs).toBe(1);
          yield* Deferred.succeed(done, undefined);
        });
      }
    }
    await Effect.runPromise(runBackground(createApplication(Root), done));
  });
});
