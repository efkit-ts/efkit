# @efkit/tasks-agenda

[![npm](https://img.shields.io/npm/v/@efkit/tasks-agenda/alpha)](https://www.npmjs.com/package/@efkit/tasks-agenda)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/tasks/tasks-agenda)

Agenda adapter for [`@efkit/tasks`](../tasks/README.md). Tasks and schedules
are Agenda jobs in the application's Agenda backend, so they survive restarts
and any worker of the deployment may run them.

```ts
import { MongoBackend } from "@agendajs/mongo-backend";
import { UseTasks } from "@efkit/tasks";
import { agendaTasks } from "@efkit/tasks-agenda";

const backend = new MongoBackend({ mongo: db, collection: "billingJobs" });
const tasks = agendaTasks<typeof taskSchemas>({ backend, namespace: "billing" });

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

`agendaTasks({ backend, namespace, jobs?, processEvery? }, token?)` returns an
adapter definition with a generated token unless you pass one.

- `backend` is an `AgendaBackend` or a token resolving to one. The
  application owns it and its connection: the adapter connects it once, on
  first use, and never disconnects it, even when the backend created the
  connection itself.
- `namespace` prefixes every job name the adapter writes, required, letters,
  digits, `_`, `.` and `-`. Every worker of one deployment uses the same
  namespace; registrations sharing a collection use different ones.
- `jobs` sets `backoff`, `concurrency` and `lockLifetime` for every job. There
  are no retries by default.
- `processEvery` is how often the worker looks for due jobs; Agenda's default
  is five seconds.

The definition's `agenda` token is the adapter's Agenda instance, for jobs of
your own under your own names. Do not start or stop it.

Only MongoDB through `@agendajs/mongo-backend` is verified. Agenda `6.2.8`
needs its backend as a separate package.

## Behavior

- Nothing connects until the worker starts or code uses the Agenda instance;
  a process started with `app: { cli: { enable: true } }` starts no worker. A backend that fails to
  connect fails startup.
- Startup defines a job per task and declared schedule and upserts each
  `@OnSchedule` as Agenda's single job of its name, first due at its first
  cron instant. Agenda starts processing only after the application is ready.
- Agenda fetches only the job names it defines: a job another producer wrote
  under another name waits in the collection instead of failing.
- Runtime schedules share one job name per namespace and are told apart by
  their id. Scheduling an id again replaces the schedule; a one-off removes
  itself after running.
- Delivery is at least once. A job that outlives its lock (`lockLifetime`,
  ten minutes by default) can be run again by another worker, so handlers
  should be idempotent.
- Shutdown stops fetching, releases jobs fetched but not started, and waits
  for running jobs. Pending jobs and schedules stay stored.
- While no worker runs, a due occurrence waits and runs once when a worker
  returns; the instants in between are not replayed. Registering a schedule
  again with another `startFrom` moves its pending occurrence, so every
  worker must declare the same schedule.

With MongoDB, concurrent workers registering the same schedule need a unique
index the host creates on a dedicated collection:

```ts
await db
  .collection("billingJobs")
  .createIndex({ name: 1, type: 1 }, { unique: true, partialFilterExpression: { type: "single" } });
```

A duplicate-key error from an identical concurrent registration is accepted
once the stored definition reads back the same; a different stored definition
fails startup with `InvalidTaskSchedule`.

## Removing a schedule

Ordinary shutdown keeps schedules. Before removing or renaming an
`@OnSchedule`, cancel its job by its exact name from the declaring module's
execute hook:

```ts
import type { ModuleContext } from "@efkit/core";
import { taskBackendKeys } from "@efkit/tasks";

class BillingModule {
  async onApplicationExecute(module: ModuleContext) {
    await module.get(tasks.agenda).cancel({
      name: taskBackendKeys.schedule("billing", "daily-report"),
    });
  }
}
```

## Integration tests

The live tests are skipped unless `EFKIT_TEST_MONGODB_URI` is set. They create
uniquely named collections in the `efkit-tasks-test` database and drop it.

```sh
docker run -d --name efkit-tasks-mongo -p 127.0.0.1:27027:27017 mongo:8
EFKIT_TEST_MONGODB_URI="mongodb://127.0.0.1:27027/?directConnection=true" \
  pnpm exec vitest run packages/tasks/tasks-agenda/test
```
