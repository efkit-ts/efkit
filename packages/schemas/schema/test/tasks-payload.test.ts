import type { TaskContext } from "@efkit/tasks";
import { documentation } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { eventMetadata } from "@efkit/events";
import { TaskPayloadMiddleware } from "@efkit/tasks";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { Payload } from "../src/events/tasks/index.js";

const Notification = Schema.Struct({ userId: Schema.String });

@Payload(Notification)
class SendNotification {
  handle(context: TaskContext<typeof Notification>) {
    const userId: string = context.payload.userId;
    return userId;
  }
}

describe("@efkit/schema/tasks @Payload", () => {
  it("records the model for both schema and tasks, and attaches the task payload middleware", () => {
    const attached = metadata.get(eventMetadata.attached, SendNotification);
    expect(attached).toHaveLength(1);
    expect(attached?.[0]).toMatchObject({
      middleware: TaskPayloadMiddleware,
      scope: "local",
      parameters: { model: Notification },
    });
    expect(metadata.get(documentation.payload, SendNotification)).toBe(Notification);
  });

  it("rejects a second payload declaration", () => {
    expect(() => {
      @Payload(Notification)
      @Payload(Notification)
      class Twice {
        handle(_context: TaskContext<typeof Notification>) {}
        static readonly declared = true;
      }
      void Twice;
    }).toThrow(/already has a payload declaration/);
  });

  it("decodes the task input into context.payload, and fails on invalid input", async () => {
    const valid = { input: { userId: "12" }, payload: undefined, result: undefined };
    await Effect.runPromise(
      TaskPayloadMiddleware.prototype.validate(valid as never, {
        model: Notification,
      }) as Effect.Effect<void>,
    );
    expect(valid.payload).toEqual({ userId: "12" });
    const invalid = { input: { userId: 12 }, payload: undefined, result: undefined };
    const exit = await Effect.runPromiseExit(
      TaskPayloadMiddleware.prototype.validate(invalid as never, {
        model: Notification,
      }) as Effect.Effect<void>,
    );
    expect(exit._tag).toBe("Failure");
    expect(invalid.payload).toBeUndefined();
  });
});

describe("@Payload constrains the handler to the model's own context", () => {
  // Type-level test: the compiler checks the @ts-expect-error cases; there is nothing to run.
  it.skip("accepts the matching context and rejects wider, narrower and differently encoded ones", () => {
    const A = Schema.Struct({ a: Schema.String });
    const Wider = Schema.Struct({ a: Schema.Unknown });
    const Narrower = Schema.Struct({ a: Schema.Literal("x") });
    const T1 = Schema.Struct({ when: Schema.Date });
    const T2 = Schema.Struct({ when: Schema.DateFromString });

    // @ts-expect-error the context schema is wider than the @Payload model.
    @Payload(A)
    class PayloadAWithWideContext {
      handle(_context: TaskContext<typeof Wider>) {}
    }
    // @ts-expect-error the context schema is narrower than the @Payload model.
    @Payload(Wider)
    class PayloadWideWithNarrowContext {
      handle(_context: TaskContext<typeof Narrower>) {}
    }
    // @ts-expect-error same decoded type, different encoded type.
    @Payload(T1)
    class SameDecodedDifferentEncoded {
      handle(_context: TaskContext<typeof T2>) {}
    }
    @Payload(T1)
    class DateHandler {
      handle(context: TaskContext<typeof T1>) {
        const when: Date = context.payload.when;
        return when;
      }
    }
    class Service {}
    @Payload(Notification)
    class WithDependency {
      constructor(private readonly service: Service) {}
      async *handle(context: TaskContext<typeof Notification>) {
        const userId: string = context.payload.userId;
        yield userId;
      }
    }
    class Untyped {
      handle(_context: never) {}
    }
    // @ts-expect-error a handler without the model's context is rejected.
    @Payload(Notification)
    class NoContext {
      handle(_context: string) {}
    }
    expect(DateHandler).toBeInstanceOf(Function);
    void [
      PayloadAWithWideContext,
      PayloadWideWithNarrowContext,
      SameDecodedDifferentEncoded,
      DateHandler,
      WithDependency,
      Untyped,
      NoContext,
    ];
  });
});
