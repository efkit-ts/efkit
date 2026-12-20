import type { EventContext } from "@efkit/events";
import type { ScheduleContext, TaskContext } from "@efkit/tasks";
import { OnSchedule } from "@efkit/tasks";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

const Notification = Schema.Struct({ userId: Schema.String });

describe("task types", () => {
  it("gives a scheduled handler no task payload", () => {
    @OnSchedule("0 8 * * *")
    class Scheduled {
      handle(context: ScheduleContext) {
        return context.event.id;
      }
    }
    // @ts-expect-error a scheduled handler has no task context.
    @OnSchedule("0 8 * * *")
    class Wrong {
      handle(_context: TaskContext<typeof Notification>) {}
    }
    const plain: EventContext = {} as EventContext;
    expect(Scheduled).toBeInstanceOf(Function);
    void Wrong;
    void plain;
  });
});
