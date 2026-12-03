import type { HandlerClass } from "@effex/events";
import type { TaskContext } from "@effex/tasks";
import type { TaskAdapter, TaskModuleOptions, TaskService, TaskSchemas } from "@effex/tasks";
import { createToken } from "@effex/core/extension";
import { metadata } from "@effex/core/extension";
import { eventName } from "@effex/events";
import { EventModule } from "@effex/events";
import { OnSchedule, OnTask, taskMetadata } from "@effex/tasks";
import { Schema } from "effect";
import * as Cron from "effect/Cron";
import { describe, expect, it } from "vitest";
import { planTasks } from "../src/events/plan-tasks.js";
import { payload } from "./support/payload.js";

const Owner = class Owner {};
const Notification = Schema.Struct({ userId: Schema.String });
const Refund = Schema.Struct({ orderId: Schema.Number });

@OnTask("send-notification")
@payload(Notification)
class SendNotification {
  handle(context: TaskContext<typeof Notification>) {
    return context.payload.userId;
  }
}

@OnTask("refund-order")
@payload(Refund)
class RefundOrder {
  async handle(_context: TaskContext<typeof Refund>) {}
}

@OnSchedule("0 0 8 * * *", {
  id: "daily-report",
  startFrom: new Date("2027-01-01T00:00:00Z"),
})
class DailyReport {
  handle() {}
}

function registry(...handlers: HandlerClass[]) {
  const options = {
    adapter: class Adapter {},
    token: class Tasks {},
    handlers,
    schemas: { "send-notification": Notification, "refund-order": Refund },
  };
  return {
    options,
    plan: () => planTasks(options as unknown as TaskModuleOptions, Owner, metadata),
  };
}

describe("@OnTask", () => {
  it("rejects names outside the task name grammar", () => {
    for (const name of ["", "a:b", "a{b}", "*", "a b", "-lead", ".lead", 42, null, undefined]) {
      expect(() =>
        OnTask(name as string)(
          class X {
            handle() {}
          },
        ),
      ).toThrow(TypeError);
    }
    // The name is checked before any class is decorated.
    expect(() => OnTask("ok")).not.toThrow();
  });

  it("routes the handler under task:name and records the name", () => {
    expect(metadata.get(taskMetadata.task, SendNotification)).toBe("send-notification");
    expect(eventName(EventModule.getEvent(SendNotification)!)).toBe("task:send-notification");
  });

  it("rejects a second task or schedule declaration on one handler", () => {
    let declared: unknown;
    expect(() => {
      @OnTask("twice")
      @OnTask("once")
      class Twice {
        handle() {}
      }
      declared = Twice;
    }).toThrow(/already has an @On declaration/);
    expect(() => {
      @OnTask("both")
      @OnSchedule("0 0 8 * * *", { id: "both" })
      class Both {
        handle() {}
      }
      declared = Both;
    }).toThrow(/already has an @On declaration/);
    expect(declared).toBeUndefined();
  });
});

describe("@OnSchedule", () => {
  it("rejects an unusable cron, id, startFrom or timezone when the class is declared", () => {
    const start = new Date("2027-01-01T00:00:00Z");
    expect(() =>
      OnSchedule(42 as never)(
        class X {
          handle() {}
        },
      ),
    ).toThrow(/cron expression/);
    expect(() =>
      OnSchedule("0 0 8 * * *", { id: "a:b" })(
        class X {
          handle() {}
        },
      ),
    ).toThrow(/schedule id/);
    expect(() =>
      OnSchedule("0 0 8 * * *", { startFrom: "2027" as never })(
        class X {
          handle() {}
        },
      ),
    ).toThrow(/valid Date/);
    expect(() =>
      OnSchedule("0 0 8 * * *", { startFrom: new Date("nope") })(
        class X {
          handle() {}
        },
      ),
    ).toThrow(/valid Date/);
    expect(() =>
      OnSchedule("0 0 8 * * *", { timezone: 7 as never })(
        class X {
          handle() {}
        },
      ),
    ).toThrow(/named timezone/);
    expect(() =>
      OnSchedule("0 0 8 * * *", { startFrom: start })(
        class X {
          handle() {}
        },
      ),
    ).not.toThrow();
  });

  it("takes the class name as the id and snapshots startFrom when the decorator runs", () => {
    const start = new Date("2027-01-01T00:00:00Z");
    @OnSchedule("0 0 8 * * *", { startFrom: start })
    class Weekly {
      handle() {}
    }
    start.setFullYear(2030);
    expect(metadata.get(taskMetadata.schedule, Weekly)).toEqual({
      cron: "0 0 8 * * *",
      startFrom: Date.parse("2027-01-01T00:00:00Z"),
      id: "Weekly",
    });
    expect(Object.isFrozen(metadata.get(taskMetadata.schedule, Weekly))).toBe(true);
    expect(eventName(EventModule.getEvent(Weekly)!)).toBe("task:schedule:Weekly");
  });

  it("keeps the Cron every() returns and the timezone as declared", () => {
    const cron = Cron.parseUnsafe("0 0 8 * * 1");
    @OnSchedule(cron, { id: "monday", timezone: "Asia/Bangkok" })
    class Monday {
      handle() {}
    }
    expect(metadata.get(taskMetadata.schedule, Monday)).toEqual({
      cron,
      timezone: "Asia/Bangkok",
      id: "monday",
    });
  });

  it("needs a usable class name when no id is given", () => {
    const anonymous = () =>
      class {
        handle() {}
      };
    expect(anonymous().name).toBe("");
    expect(() => OnSchedule("0 0 8 * * *")(anonymous())).toThrow(/needs an id/);
  });
});

describe("planTasks", () => {
  it("builds the plan from matching decorators and registry", () => {
    const { plan } = registry(SendNotification, RefundOrder, DailyReport);
    const built = plan();
    expect([...built.tasks.keys()]).toEqual(["send-notification", "refund-order"]);
    expect(built.tasks.get("refund-order")?.schema).toBe(Refund);
    expect(built.tasks.get("refund-order")?.handler).toBe(RefundOrder);
    expect(built.scheduleIds).toEqual(new Set(["daily-report"]));
    expect(built.schedules[0]).toMatchObject({
      id: "daily-report",
      handler: DailyReport,
      startFrom: Date.parse("2027-01-01T00:00:00Z"),
    });
    expect(built.schedules[0]?.cron).toMatchObject({ text: "0 0 8 * * *", timezone: "UTC" });
    expect(built.owner).toBe(Owner);
    expect(Object.isFrozen(built.handlers)).toBe(true);
  });

  it("rejects handlers without exactly one task or schedule declaration", () => {
    class Plain {
      handle() {}
    }
    expect(registry(SendNotification, Plain).plan).toThrow(
      /Plain needs exactly one @OnTask or @OnSchedule/,
    );
    expect(registry(RefundOrder).plan).toThrow(/"send-notification" has no @OnTask handler/);
  });

  it("rejects a task handler whose @Payload is missing or is another schema", () => {
    @OnTask("send-notification")
    class NoPayload {
      handle() {}
    }
    expect(registry(NoPayload, RefundOrder).plan).toThrow(/NoPayload needs @Payload/);
    @OnTask("send-notification")
    @payload(Schema.Struct({ userId: Schema.String }))
    class SameShape {
      handle() {}
    }
    expect(registry(SameShape, RefundOrder).plan).toThrow(
      /@Payload of SameShape is not the registry schema of task "send-notification"/,
    );
    @OnTask("unknown")
    @payload(Notification)
    class NoEntry {
      handle() {}
    }
    expect(registry(NoEntry).plan).toThrow(/Task "unknown" has no entry in the schema registry/);
    @OnTask("send-notification")
    @payload(Schema.String)
    class OtherModel {
      handle() {}
    }
    expect(registry(OtherModel, RefundOrder).plan).toThrow(/not the registry schema/);
  });

  it("rejects duplicate task names and schedules that carry a payload or share an id", () => {
    @OnTask("refund-order")
    @payload(Refund)
    class SecondRefund {
      handle() {}
    }
    expect(registry(SendNotification, RefundOrder, SecondRefund).plan).toThrow(
      /Task "refund-order" is declared by RefundOrder and SecondRefund/,
    );
    @OnSchedule("0 0 9 * * *", { id: "with-payload" })
    @payload(Notification)
    class ScheduledWithPayload {
      handle() {}
    }
    expect(registry(SendNotification, RefundOrder, ScheduledWithPayload).plan).toThrow(
      /ScheduledWithPayload runs on a schedule and takes no @Payload/,
    );
    @OnSchedule("0 0 9 * * *", { id: "daily-report" })
    class SameId {
      handle() {}
    }
    expect(registry(SendNotification, RefundOrder, DailyReport, SameId).plan).toThrow(
      /Schedule "daily-report" is declared by two handlers/,
    );
  });

  it("names the handler whose schedule cannot be normalized", () => {
    const cron = Cron.parseUnsafe("0 0 8 * * 1", "Asia/Bangkok");
    @OnSchedule(cron, { id: "zoned", timezone: "UTC" })
    class Zoned {
      handle() {}
    }
    expect(registry(SendNotification, RefundOrder, Zoned).plan).toThrow(
      /@OnSchedule "zoned" of Zoned: The Cron runs in Asia\/Bangkok but timezone asks for UTC/,
    );
  });

  it("rejects a registry that is not task names and Effect schemas", () => {
    const raw = (schemas: unknown) => () =>
      planTasks(
        {
          adapter: createToken<TaskAdapter<TaskSchemas>>("adapter"),
          token: createToken<TaskService<TaskSchemas>>("tasks"),
          handlers: [SendNotification, RefundOrder],
          schemas: schemas as TaskSchemas,
        },
        Owner,
        metadata,
      );
    expect(raw({ "bad name": Schema.String })).toThrow(/Registry entry "bad name"/);
    expect(raw({ ok: "not a schema" })).toThrow(/Registry entry "ok"/);
    expect(raw([])).toThrow(/schema registry/);
  });
});
