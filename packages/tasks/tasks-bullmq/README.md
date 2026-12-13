# @efkit/tasks-bullmq

[![npm](https://img.shields.io/npm/v/@efkit/tasks-bullmq/alpha)](https://www.npmjs.com/package/@efkit/tasks-bullmq)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/tasks/tasks-bullmq)

BullMQ adapter for [`@efkit/tasks`](../tasks/README.md). Tasks and schedules
live in Redis, so they survive restarts and any worker of the deployment may
run them.

```ts
import { createToken } from "@efkit/core";
import { UseTasks } from "@efkit/tasks";
import { bullMqTasks } from "@efkit/tasks-bullmq";

const tasks = bullMqTasks<typeof taskSchemas>({
  connection: { host: "127.0.0.1", port: 6379 },
  namespace: "billing",
});

@UseTasks({ adapter: tasks, token: Tasks, handlers, schemas: taskSchemas })
class BillingModule {}
```

For a registry declaring `refund-order` with a numeric `orderId`, the module
can submit it in an execute hook:

```ts
import type { ModuleContext } from "@efkit/core";

class BillingModule {
  async onApplicationExecute(module: ModuleContext) {
    await module.get(tasks.token).trigger("refund-order", { orderId: 4 });
  }
}
```

`bullMqTasks({ connection, namespace, jobs? }, token?)` returns an adapter
definition with a generated token unless you pass one.

- `connection` is an `ioredis` client or cluster, `ioredis` options, or a
  token resolving to either. A client you pass stays yours: the adapter never
  closes it, and the worker uses a duplicate of it. From options the adapter
  opens its own clients and closes them at shutdown. Install `ioredis` next to
  `bullmq`.
- `namespace` is the BullMQ queue name, required, letters, digits, `_`, `.`
  and `-`. Every worker of one deployment uses the same namespace.
- `jobs` sets `attempts`, `backoff`, `removeOnComplete` and `removeOnFail` for
  every job. By default a job runs once, completed jobs are removed and failed
  ones are kept for a day (at most 1000).

The definition's `queue` token is the BullMQ `Queue` the adapter submits to,
for jobs of your own under your own names. Do not close it.

## Behavior

- Nothing connects until the worker starts or code uses the queue; a process
  started with `app: { cli: { enable: true } }` starts no worker.
- Startup registers each `@OnSchedule` as a BullMQ job scheduler and resolves
  only after Redis accepted them; an unreachable Redis fails startup.
- The worker fetches jobs only after the application is ready. Shutdown stops
  fetching, waits for running jobs, and leaves pending jobs and schedulers in
  Redis.
- Delivery is at least once: a job whose worker crashed may run again, so
  handlers should be idempotent. A job name this registration did not write
  fails instead of being acknowledged.
- A runtime schedule is a delayed job or a job scheduler keyed by its id;
  scheduling the id again replaces either kind.
- While no worker runs, a due occurrence waits and runs once when a worker
  returns; the instants in between are not replayed. Registering a schedule
  after its first instant skips that instant.
- A worker connection error is reported to the registration's error handlers;
  BullMQ keeps reconnecting.

## Removing a schedule

Ordinary shutdown keeps schedulers. Before removing or renaming an
`@OnSchedule`, remove its scheduler by its exact id from the declaring module's
execute hook:

```ts
import type { ModuleContext } from "@efkit/core";
import { taskBackendKeys } from "@efkit/tasks";

class BillingModule {
  async onApplicationExecute(module: ModuleContext) {
    await module
      .get(tasks.queue)
      .removeJobScheduler(taskBackendKeys.schedule("billing", "daily-report"));
  }
}
```

## Integration tests

The live tests are skipped unless `EFKIT_TEST_REDIS_URL` is set. They create
uniquely named queues; use a dedicated test Redis.

```sh
redis-server --port 6390 --save "" &
EFKIT_TEST_REDIS_URL=redis://127.0.0.1:6390 pnpm exec vitest run packages/tasks/tasks-bullmq/test
```
