import type { EventContext } from "@efkit/events";
import type {
  ScheduleContext,
  TaskAdapter,
  TaskContext,
  TaskService,
  TriggerArguments,
} from "@efkit/tasks";
import { createToken, Module, serviceKey } from "@efkit/core";
import { every, inProcessTasks, OnSchedule, OnTask, UseTasks } from "@efkit/tasks";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

const Notification = Schema.Struct({ userId: Schema.String });
const Refund = Schema.Struct({ orderId: Schema.Number, action: Schema.String });
const Bill = Schema.Struct({ accountId: Schema.String, bill: Schema.String });
const taskSchemas = {
  "send-notification": Notification,
  "refund-order": Refund,
  "pay-bill": Bill,
} as const;
const TasksToken = createToken<TaskService<typeof taskSchemas>>("tasks");
const tasks = inProcessTasks<typeof taskSchemas>();

class NotificationService {
  async send(_id: string): Promise<void> {}
}

@OnTask("refund-order")
class RefundOrder {
  async handle(context: TaskContext<typeof Refund>) {
    const orderId: number = context.payload.orderId;
    const input: unknown = context.input;
    void orderId;
    void input;
  }
}

@OnTask("send-notification")
class SendNotification {
  async *handle(context: TaskContext<typeof Notification>) {
    const notifications = yield* serviceKey(NotificationService);
    await notifications.send(context.payload.userId);
  }
}

@OnSchedule(every("day").at("8:00"), {
  id: "daily-report",
  startFrom: new Date("2027-01-01T00:00:00Z"),
})
class DailyReport {
  // A scheduled handler has no payload to read.
  async handle(context: ScheduleContext) {
    return context.payload;
  }
}

@Module()
@UseTasks({
  adapter: tasks,
  token: TasksToken,
  handlers: [SendNotification, RefundOrder, DailyReport],
  schemas: taskSchemas,
})
class Root {}

// The declarations are what these cases verify; the bodies run only where a value exists.
declare const app: { get<T>(token: never): T };
const adapterOf = () => app.get<TaskAdapter<typeof taskSchemas>>(tasks.token as never);
const serviceOf = () => app.get<TaskService<typeof taskSchemas>>(TasksToken as never);

describe("task types", () => {
  // Type-level test: the compiler checks the @ts-expect-error cases; there is nothing to run.
  it.skip("types trigger, scheduleTask and unscheduleTask by the registry", async () => {
    const adapter = adapterOf();
    const service = serviceOf();
    const accepted: Promise<void> = adapter.trigger("send-notification", { userId: "123" });
    const id: string = await service.scheduleTask(
      "refund-order",
      { id: "refund-4", at: new Date("2026-12-10T09:00:00Z") },
      { orderId: 4, action: "refund" },
    );
    const recurring: string = await service.scheduleTask(
      "pay-bill",
      { id: "electricity", repeat: every("month").at("1, 9:00") },
      { accountId: "me", bill: "electricity" },
    );
    const later: string = await service.scheduleTask(
      "pay-bill",
      { id: "water", at: new Date("2027-01-04T00:00:00Z"), repeat: "0 9 * * 1" },
      { accountId: "me", bill: "water" },
    );
    const cancelled: Promise<void> = service.unscheduleTask("water");
    expect([accepted, id, recurring, later, cancelled]).toBeDefined();
  });

  // Type-level test: the compiler checks the @ts-expect-error cases; there is nothing to run.
  it.skip("rejects names and inputs the registry does not declare", () => {
    // @ts-expect-error the payload has a field the schema does not.
    void adapter.trigger("send-notification", { wrong: 123 });
    // @ts-expect-error an unknown name is not a task.
    void adapter.trigger("unknown", {});
    // @ts-expect-error the input argument is required.
    void adapter.trigger("send-notification");
    const two = { a: Schema.Struct({ a: Schema.String }), b: Schema.Struct({ b: Schema.Number }) };
    const both = app.get<TaskAdapter<typeof two>>(inProcessTasks<typeof two>().token as never);
    const name: "a" | "b" = Math.random() > 0.5 ? "a" : "b";
    // @ts-expect-error a union of names cannot pair with the input of one of them.
    void both.trigger(name, { a: "x" });
    // @ts-expect-error correlated names: this input belongs to b.
    void both.trigger(name, { b: 1 });
    const args: TriggerArguments<typeof two> = ["a", { a: "x" }];
    expect(args[0]).toBe("a");
  });

  // Type-level test: the compiler checks the @ts-expect-error cases; there is nothing to run.
  it.skip("takes the encoded type as input and gives the handler the decoded type", () => {
    const Report = Schema.Struct({ at: Schema.DateFromString });
    const reports = { report: Report } as const;
    const reportAdapter = app.get<TaskAdapter<typeof reports>>(
      inProcessTasks<typeof reports>().token as never,
    );
    void reportAdapter.trigger("report", { at: "2027-01-01T00:00:00Z" });
    // @ts-expect-error the caller submits the encoded string, not the decoded Date.
    void reportAdapter.trigger("report", { at: new Date() });
    const reportService = app.get<TaskService<typeof reports>>(
      createToken<TaskService<typeof reports>>("report") as never,
    );
    void reportService.scheduleTask(
      "report",
      { id: "r", repeat: "0 8 * * *" },
      { at: "2027-01-01" },
    );
    // @ts-expect-error the schedule input is the encoded type too.
    void reportService.scheduleTask("report", { id: "r", at: new Date() }, { at: new Date() });
    class ReportHandler {
      handle(context: TaskContext<typeof Report>) {
        const at: Date = context.payload.at;
        return at.toISOString();
      }
    }
    expect(ReportHandler).toBeInstanceOf(Function);
  });

  // Type-level test: the compiler checks the @ts-expect-error cases; there is nothing to run.
  it.skip("requires an id and a time, and only names tasks", () => {
    const service = serviceOf();
    // @ts-expect-error a schedule name is not a task.
    void service.scheduleTask("daily-report", { id: "x", at: new Date() }, {});
    // @ts-expect-error neither at nor repeat.
    void service.scheduleTask("refund-order", { id: "x" }, { orderId: 4 });
    // @ts-expect-error the input is the encoded type.
    void service.scheduleTask("refund-order", { id: "x", at: new Date() }, { orderId: "4" });
    // @ts-expect-error an unknown task.
    void service.scheduleTask("unknown", { id: "x", at: new Date() }, {});
    // @ts-expect-error the id is required.
    void service.scheduleTask("refund-order", { at: new Date() }, { orderId: 4 });
    // @ts-expect-error an explicit undefined is not a time.
    void service.scheduleTask("refund-order", { id: "x", at: undefined }, { orderId: 4 });
    expect(service).toBeDefined();
  });

  // Type-level test: the compiler checks the @ts-expect-error cases; there is nothing to run.
  it.skip("keeps JSON-compatible registries and rejects the others", () => {
    const ok = {
      nested: Schema.Struct({
        list: Schema.Array(Schema.String),
        nullable: Schema.NullOr(Schema.Number),
        nested: Schema.Struct({ deep: Schema.Boolean }),
      }),
      optional: Schema.Struct({ maybe: Schema.optionalKey(Schema.String) }),
      array: Schema.Array(Schema.Struct({ n: Schema.Number })),
      interface: Schema.Struct({ tags: Schema.Array(Schema.String) }),
    };
    const fine = inProcessTasks<typeof ok>();
    const fineAdapter = app.get<TaskAdapter<typeof ok>>(fine.token as never);
    void fineAdapter.trigger("nested", { list: ["a"], nullable: null, nested: { deep: true } });
    void fineAdapter.trigger("optional", {});
    void fineAdapter.trigger("optional", { maybe: "x" });
    void fineAdapter.trigger("array", [{ n: 1 }]);
    const bad = {
      u: Schema.Struct({ value: Schema.Unknown }),
      b: Schema.Struct({ big: Schema.BigInt }),
    };
    // @ts-expect-error encoded types must be JSON data.
    const rejected = inProcessTasks<typeof bad>();
    void rejected;
    // `Schema.optional` accepts an explicit `undefined`, which JSON cannot carry.
    const explicit = { plain: Schema.Struct({ maybe: Schema.optional(Schema.String) }) };
    // @ts-expect-error an explicit undefined is not JSON.
    void inProcessTasks<typeof explicit>();
    expect(fineAdapter).toBeDefined();
  });

  // Type-level test: the compiler checks the @ts-expect-error cases; there is nothing to run.
  it.skip("requires the adapter and the service token to name the same registry", () => {
    const a = { a: Schema.Struct({ a: Schema.String }) };
    const b = { b: Schema.Struct({ b: Schema.Number }) };
    UseTasks({
      adapter: inProcessTasks<typeof a>(),
      // @ts-expect-error the service token names another registry.
      token: createToken<TaskService<typeof b>>("t"),
      handlers: [],
      schemas: a,
    })(Root);
    UseTasks({
      // @ts-expect-error the adapter definition names another registry.
      adapter: inProcessTasks<typeof b>(),
      token: createToken<TaskService<typeof a>>("t"),
      handlers: [],
      schemas: a,
    })(Root);
    UseTasks({
      // @ts-expect-error the adapter token names another registry.
      adapter: createToken<TaskAdapter<typeof b>>("t"),
      token: createToken<TaskService<typeof a>>("t"),
      handlers: [],
      schemas: a,
    })(Root);
    UseTasks({
      adapter: createToken<TaskAdapter<typeof a>>("t"),
      token: createToken<TaskService<typeof a>>("t"),
      handlers: [],
      schemas: a,
    })(Root);
    expect(Root).toBeInstanceOf(Function);
  });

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
