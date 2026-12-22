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
