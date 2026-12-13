# @efkit/tasks

[![npm](https://img.shields.io/npm/v/@efkit/tasks/alpha)](https://www.npmjs.com/package/@efkit/tasks)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/tasks/tasks)

Typed background tasks and cron schedules on the event lifecycle. A task is a
handler declared at bootstrap; code submits it by name with input that its
schema's encoded type checks at compile time. The in-process adapter ships
here; [`@efkit/tasks-bullmq`](../tasks-bullmq/README.md) and
[`@efkit/tasks-agenda`](../tasks-agenda/README.md) persist tasks and schedules.

```ts
import type { TaskContext, TaskService } from "@efkit/tasks";
import { Module, createToken, type ModuleContext } from "@efkit/core";
import { Payload } from "@efkit/schema/tasks";
import { OnSchedule, OnTask, UseTasks, every, inProcessTasks } from "@efkit/tasks";
import { Schema } from "effect";

const Refund = Schema.Struct({ orderId: Schema.Number });
const Bill = Schema.Struct({ accountId: Schema.String, bill: Schema.String });
const taskSchemas = { "refund-order": Refund, "pay-bill": Bill } as const;

@OnTask("refund-order")
@Payload(Refund)
class RefundOrder {
  async handle(context: TaskContext<typeof Refund>) {
    // Refund context.payload.orderId.
  }
}

@OnTask("pay-bill")
@Payload(Bill)
class PayBill {
  async handle(context: TaskContext<typeof Bill>) {}
}

// A pure schedule: no input, fixed when the class is declared.
@OnSchedule(every("day").at("8:00"), { id: "daily-report" })
class DailyReport {
  async handle() {}
}

const tasks = inProcessTasks<typeof taskSchemas>();
const Tasks = createToken<TaskService<typeof taskSchemas>>("tasks");

@Module()
@UseTasks({
  adapter: tasks,
  token: Tasks,
  handlers: [RefundOrder, PayBill, DailyReport],
  schemas: taskSchemas,
})
class Root {
  async onApplicationExecute(module: ModuleContext) {
    await module.get(tasks.token).trigger("refund-order", { orderId: 4 });
    const service = module.get(Tasks);
    await service.scheduleTask(
      "pay-bill",
      { id: "electricity", repeat: every("month").at("1, 9:00") },
      { accountId: "me", bill: "electricity" },
    );
    await service.unscheduleTask("electricity");
  }
}
```

## Declaring tasks

- `@OnTask(name)` declares a task handler; `@Payload(schema)` from
  `@efkit/schema/tasks` decodes `context.payload` in the `validate` stage of
  `TaskLifecycle`. `context.input` is the JSON as submitted.
- `@OnSchedule(cron, { id?, timezone?, startFrom? })` declares a handler that
  runs at each cron instant. It takes no input and nothing changes it at
  runtime. `id` defaults to the class name; BullMQ and Agenda store the
  schedule under it, so give persistent schedules an explicit id.
- `UseTasks({ adapter, token, handlers, schemas, middleware?, errorHandlers? })`
  registers the handlers on the declaring module. `schemas` is an `as const`
  name-to-schema registry; bootstrap requires exactly one `@OnTask` handler
  per entry, whose `@Payload` is that entry's schema. `middleware` hooks
  `TaskLifecycle` stages for these handlers; `errorHandlers` receive their
  failures.
- `every(interval, unit)` and `every(unit).at(...)` build an Effect `Cron`.
  Cron strings with five or six fields are also accepted.

Handlers are built in the declaring module's scope before the application is
ready. Each run gets its own context, scope and invocation id.

## Submitting and scheduling

`module.get(tasks.token).trigger(name, input)` submits a task now from a
lifecycle hook's module context.
`TaskService.scheduleTask(name, { id, at?, repeat?, timezone? }, input)` runs a
task once at `at`, or on `repeat` from the first cron instant at or after `at`
(from the call without `at`). It resolves with `id`; scheduling an id again
replaces that schedule. `unscheduleTask(id)` cancels it from any code that
knows the id. Ids are letters, digits, `_`, `.` and `-`, and may not repeat a
declared `@OnSchedule` id.

All three resolve once the adapter accepted the request, not when the task
ran. Calls made before the application is ready wait for it. A process started
with `app: { cli: { enable: true } }` starts no worker, and these calls reject.

Input must be JSON data: the encoded type of every registry schema is checked
at compile time, and `trigger`/`scheduleTask` snapshot the input and reject
anything else before submitting. Decoding happens when the task runs, so a
caller that bypasses the types can submit JSON that later fails validation;
that failure reaches the registration's error handlers.

Errors are `Schema.TaggedError` classes:

| Error                 | When                                                                |
| --------------------- | ------------------------------------------------------------------- |
| `InvalidTaskInput`    | The input is not JSON data.                                         |
| `UnknownTask`         | The registration declares no task of that name.                     |
| `InvalidTaskSchedule` | Missing or invalid `at`, cron, timezone or id.                      |
| `UnknownTaskSchedule` | `unscheduleTask` found no pending schedule with that id.            |
| `TaskUnavailable`     | The adapter is stopping, failed, or the process runs commands only. |
| `TaskQueueFull`       | The in-process queue holds `maxPending` tasks.                      |

## Time zones and missed runs

Cron is evaluated in the Cron's own zone, else the declaration's or call's
`timezone`, else the application's `app.timezone`, else `UTC`. Each is a named
IANA zone; offset ids such as `+02:00` are rejected. `app.timezone` is the
default of every schedule of every `UseTasks` registration:

```ts
createApplication(AppModule, { app: { timezone: "Asia/Bangkok" } });
```

It does not change the process timezone, and a schedule a persistent backend
stored earlier keeps the zone it was stored with. A value that is not a named
zone fails startup when `TaskModule` is installed. `startFrom` delays the first
occurrence to the first cron instant at or after it. A run that is late is not
replayed for each missed instant: the next occurrence is the following cron
instant.

## In-process adapter

`inProcessTasks<typeof taskSchemas>({ maxPending? })` runs tasks one at a time
in a FIFO queue in this process; `maxPending` (1024 by default) bounds the
waiting tasks. Schedules are timers in the same process. Everything is lost
when the process stops: re-create runtime schedules after bootstrap. Shutdown
stops admission, then waits for the accepted tasks before the event bus stops.
A handler failure is reported and does not stop the worker.

## Failures and shutdown

A handler failure goes to the registration's error handlers and is not
retried by this package. A worker that fails is reported once, later calls
reject with its cause, and shutdown fails with it. Shutdown waits for running
handlers; there is no timeout.
