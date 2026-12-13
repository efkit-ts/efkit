---
title: Background tasks
description: Register tasks and select in-process or persistent execution.
---

`@efkit/tasks` registers typed handlers and schedules. Declare tasks with
`@OnTask`, associate payload schemas, and register them with `UseTasks`.
Submitting a task confirms that the adapter accepted it; it does not mean the
handler has finished.

## Supported adapters

- **In process:** `inProcessTasks` from [`@efkit/tasks`](/api/tasks/) keeps
  work in memory.
- **BullMQ:** `bullMqTasks` from
  [`@efkit/tasks-bullmq`](/api/tasks-bullmq/) persists work in Redis.
- **Agenda:** `agendaTasks` from
  [`@efkit/tasks-agenda`](/api/tasks-agenda/) persists work in an Agenda
  backend supplied by the application.

Persistent delivery is at least once, so handlers must tolerate repeated
execution.

## A custom adapter

A task adapter is any object with one method:

```ts
import type { TaskAdapter, TaskSchemas, TriggerArguments } from "@efkit/tasks";

interface TaskAdapter<S extends TaskSchemas> {
  trigger(...args: TriggerArguments<S>): Promise<void>;
}
```

`trigger` submits the task for now and resolves when the adapter accepted it,
not when the task ran. Register your implementation with `UseTasks`:

```ts
import { Module } from "@efkit/core";
import { UseTasks } from "@efkit/tasks";

class QueueAdapter {
  async trigger(name: "greet", input: { name: string }) {
    await queue.enqueue(name, input);
  }
}

@Module()
@UseTasks({ adapter: QueueAdapter, token: Tasks, handlers: [Greet], schemas })
class TasksModule {}
```

See [Write your extension](/extensions/write-your-extension/) for how a
module resolves an adapter.

Register a typed task with the in-process adapter:

```ts
import { createToken, Module, type ModuleContext } from "@efkit/core";
import { Payload } from "@efkit/schema/tasks";
import {
  every,
  inProcessTasks,
  OnSchedule,
  OnTask,
  UseTasks,
  type TaskContext,
  type TaskService,
} from "@efkit/tasks";
import { Schema } from "effect";

const Greeting = Schema.Struct({ name: Schema.String });
const schemas = { greet: Greeting } as const;
const tasks = inProcessTasks<typeof schemas>();
const Tasks = createToken<TaskService<typeof schemas>>("tasks");

@OnTask("greet")
@Payload(Greeting)
class Greet {
  handle(context: TaskContext<typeof Greeting>) {
    console.log(`Hello, ${context.payload.name}!`);
  }
}

@OnSchedule(every("day").at("8:00"), { id: "daily-report", timezone: "UTC" })
class DailyReport {
  handle() {
    console.log("Run the daily report");
  }
}

@Module()
@UseTasks({ adapter: tasks, token: Tasks, handlers: [Greet, DailyReport], schemas })
class GreetingTasksModule {
  async onApplicationExecute(module: ModuleContext) {
    await module.get(tasks.token).trigger("greet", { name: "Ada" });
    const service = module.get(Tasks);
    await service.scheduleTask(
      "greet",
      { id: "morning-greeting", repeat: every("day").at("8:00") },
      { name: "Ada" },
    );
    await service.unscheduleTask("morning-greeting");
  }
}
```

The execute hook submits a task, schedules it repeatedly, and cancels the
schedule. These calls resolve when the adapter accepts the request.

`@OnSchedule` declares a fixed, input-free handler; the explicit ID keeps a
persistent schedule identifiable. The example runs at 08:00 UTC. In-process
tasks and schedules are lost when the process stops.

## BullMQ

Install `@efkit/tasks-bullmq`, `bullmq` and `ioredis`, and replace the
`tasks` definition above with a Redis-backed adapter:

```ts
import { bullMqTasks } from "@efkit/tasks-bullmq";

const tasks = bullMqTasks<typeof schemas>({
  connection: { host: "127.0.0.1", port: 6379 },
  namespace: "greetings",
});
```

Keep the same `UseTasks` registration and submission calls. Workers sharing a
deployment use the same namespace. The adapter owns clients it creates from
connection options; a client passed by the application stays externally owned.

## Agenda

Install `@efkit/tasks-agenda`, `agenda`, `@agendajs/mongo-backend` and
`mongodb`. Replace the `tasks` definition above with a Mongo-backed Agenda
adapter:

```ts
import { MongoBackend } from "@agendajs/mongo-backend";
import { agendaTasks } from "@efkit/tasks-agenda";
import { MongoClient } from "mongodb";

const mongo = new MongoClient("mongodb://127.0.0.1:27017");
await mongo.connect();
const db = mongo.db("greetings");
const backend = new MongoBackend({ mongo: db, collection: "jobs" });
const tasks = agendaTasks<typeof schemas>({ backend, namespace: "greetings" });
```

The host owns the backend and Mongo connection; close the client after the
application stops. For concurrent workers registering the same fixed schedule,
create the unique index described in the
[Agenda guide](https://github.com/efkit-ts/efkit/tree/main/packages/tasks/tasks-agenda).

Shutdown stops the workers; persistent pending work remains in the backend.

The [tasks guide](https://github.com/efkit-ts/efkit/tree/main/packages/tasks/tasks)
shows task and schedule registration. Run [an in-process task](/guides/in-process-task/)
without an external service.
