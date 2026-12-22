import type {
  PreparedSchedule,
  TaskAdapter,
  TaskSchemas,
  TaskStartContext,
  TaskWorker,
} from "@efkit/tasks";
import type { Job, QueueOptions } from "bullmq";
import type { Context, Scope } from "effect";
import type { RedisOptions } from "ioredis";
import {
  InvalidTaskSchedule,
  TaskGate,
  TaskUnavailable,
  UnknownTaskSchedule,
  assertPortableCron,
  backendJob,
  dispatchToBackend,
  firstOccurrence,
  isTaskName,
  submitToBackend,
  taskBackendKeys,
} from "@efkit/tasks";
import { Queue, Worker } from "bullmq";
import { Cause, Deferred, Effect } from "effect";
import { Cluster, Redis } from "ioredis";
import type { BullMqConnection, BullMqJobOptions } from "../types/bullmq.js";
import { isBullMqClient } from "../lib/is-bullmq-client.js";

const RedisClient = Redis as new (options: object) => Redis;

const DEFAULT_JOBS: BullMqJobOptions = {
  attempts: 1,
  removeOnComplete: true,
  removeOnFail: { age: 86_400, count: 1_000 },
};

/**
 * Runs tasks through BullMQ: an owned `Queue` submits, an owned `Worker` processes, and a schedule is a job
 * scheduler or a delayed job keyed by its id. Jobs survive a restart and may be delivered more than once.
 */
export class BullMqTasks implements TaskAdapter<TaskSchemas>, TaskWorker {
  readonly #gate = new TaskGate();
  /** Set for clients the adapter opened from options; clients the application passed stay its own. */
  readonly #owned: Redis[];
  /** The options a start opens its worker's client from; undefined for a client the application passed. */
  readonly #options: RedisOptions | undefined;
  /** The producer the queue submits through. */
  readonly #client: Redis | Cluster;
  /** BullMQ requires unlimited command retries on a worker's connection; opened for a start from options. */
  #workerClient: Redis | undefined;
  readonly #queue: Queue;
  readonly #jobs: BullMqJobOptions;
  #context: TaskStartContext | undefined;
  #environment: Context.Context<never> | undefined;
  #worker: Worker | undefined;
  #stopped: Deferred.Deferred<void, never> | undefined;
  #closing: Promise<void> | undefined;

  constructor(
    readonly namespace: string,
    connection: BullMqConnection,
    jobs: BullMqJobOptions = {},
  ) {
    if (!isTaskName(namespace)) {
      throw new TypeError(
        `bullMqTasks needs a namespace of letters, digits, "_", "." and "-": ${String(namespace)}`,
      );
    }
    this.#jobs = { ...DEFAULT_JOBS, ...jobs };
    const options = (this.#options = isBullMqClient(connection) ? undefined : connection);
    // Clients opened from options connect at their first command, so nothing connects while the
    // application only configures itself.
    this.#owned = options
      ? [
          new RedisClient({
            ...options,
            lazyConnect: true,
            // Read back by BullMQ, which then skips the command it probes the server version with.
            skipVersionCheck: true,
          }),
        ]
      : [];
    this.#client = this.#owned[0] ?? (connection as Redis | Cluster);
    this.#queue = new Queue(namespace, {
      connection: this.#client,
      skipWaitingForReady: true,
      skipVersionCheck: true,
      // BullMQ otherwise writes queue metadata as soon as the queue is constructed.
      skipMetasUpdate: true,
    } as QueueOptions);
  }

  /** The queue the adapter submits to. The adapter closes it; do not close it yourself. */
  get queue(): Queue {
    return this.#queue;
  }

  trigger(name: string, input: unknown): Promise<void> {
    return submitToBackend(
      this.#gate,
      () => this.#context?.plan,
      name,
      input,
      (snapshot) =>
        this.#queue.add(taskBackendKeys.manual(name), snapshot, this.#jobs).then(() => undefined),
    );
  }

  schedule(schedule: PreparedSchedule): Promise<void> {
    return this.#request(async () => {
      const key = taskBackendKeys.scheduled(this.namespace, schedule.id);
      // The previous entry may be of the other kind, or have been created by another worker.
      await this.#remove(key);
      if (schedule.repeat === undefined) {
        await this.#queue.add(
          key,
          { task: schedule.task, input: schedule.input },
          { ...this.#jobs, jobId: key, delay: Math.max(0, schedule.first - Date.now()) },
        );
        return;
      }
      assertPortableCron(schedule.repeat, schedule.id);
      await this.#upsert(key, schedule.repeat.text, schedule.repeat.timezone, schedule.first, {
        task: schedule.task,
        input: schedule.input,
      });
    });
  }

  unschedule(id: string): Promise<void> {
    return this.#request(async () => {
      const key = taskBackendKeys.scheduled(this.namespace, id);
      if (!(await this.#remove(key))) {
        throw new UnknownTaskSchedule({ id });
      }
    });
  }

  reject(cause: unknown): void {
    this.#gate.close(cause);
  }

  stop(): Promise<void> {
    this.#gate.close(new TaskUnavailable({ message: "The task adapter is stopping" }));
    return this.#shutdown();
  }

  readonly #shutdown = (): Promise<void> => (this.#closing ??= this.#close());

  readonly start = (
    context: TaskStartContext,
  ): Effect.Effect<Effect.Effect<void, unknown>, unknown, Scope.Scope> =>
    Effect.gen({ self: this }, function* () {
      this.#environment = yield* Effect.context<never>();
      this.#context = context;
      const options = this.#options;
      // BullMQ requires unlimited command retries on a worker's connection.
      this.#workerClient = options
        ? new RedisClient({ ...options, lazyConnect: true, maxRetriesPerRequest: null })
        : undefined;
      if (this.#workerClient) {
        this.#owned.push(this.#workerClient);
      }
      this.#stopped = Deferred.makeUnsafe<void, never>();
      const stopped: Deferred.Deferred<void, never> = this.#stopped;
      // The task scope runs it after a failed startup and at shutdown; `stop` has run it before EventBus stops.
      yield* Effect.addFinalizer(() => Effect.promise(() => this.#shutdown()));
      // Startup awaits the worker and the schedules declared at bootstrap.
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      yield* Effect.tryPromise({ try: () => this.#open(context), catch: (error) => error });
      return Effect.gen({ self: this }, function* () {
        yield* context.ready.pipe(
          Effect.catchCause((cause) => context.reportFailure(cause, "task.ready")),
        );
        // Nothing was fetched or locked before this point. `run` settles when the worker closes.
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        const running = Effect.tryPromise({
          try: () => this.#worker!.run(),
          catch: (error) => error,
        });
        this.#gate.open();
        // A worker loop that fails ends the worker; a stop ends it too.
        yield* Effect.race(Effect.asVoid(running), Deferred.await(stopped));
      });
    });

  /** Waits for admission, then keeps the gate's verdict if it closed while the request was waiting. */
  async #request(change: () => Promise<void>): Promise<void> {
    await this.#gate.wait();
    this.#gate.assertOpen();
    await change();
  }

  /** Builds the worker without starting it and registers the declared schedules. */
  async #open(context: TaskStartContext): Promise<Worker> {
    const processor = async (job: Job) => {
      const task = backendJob(this.namespace, String(job.name), job.data);
      await dispatchToBackend(context.dispatch, task, this.#environment!);
    };
    const worker = new Worker(this.namespace, processor, {
      connection: this.#workerClient ?? this.#client,
      autorun: false,
    });
    // A lost connection is retried by BullMQ; the failure is still reported, never dropped.
    worker.on("error", (error) => this.#report(error));
    this.#worker = worker;
    await Promise.all(
      context.plan.schedules.map(async (declared) => {
        assertPortableCron(declared.cron, declared.id);
        const key = taskBackendKeys.schedule(this.namespace, declared.id);
        const first = firstOccurrence(declared.cron.cron, Date.now(), declared.startFrom);
        await this.#upsert(key, declared.cron.text, declared.cron.timezone, first);
      }),
    );
    return worker;
  }

  /**
   * Registers a repeating schedule under its key. BullMQ's strategy picks the first instant strictly after
   * the later of now and `startDate`; one millisecond before the first eligible instant keeps that instant.
   * `immediately` stays unset, so a registration that runs past that instant skips it instead of firing.
   */
  async #upsert(
    key: string,
    pattern: string,
    timezone: string,
    first: number,
    data?: { readonly task: string; readonly input: unknown },
  ): Promise<void> {
    if (!Number.isFinite(first)) {
      throw new InvalidTaskSchedule({ message: `Schedule ${key} has no finite first instant` });
    }
    await this.#queue.upsertJobScheduler(
      key,
      { pattern, tz: timezone, startDate: new Date(first - 1) },
      { name: key, ...(data !== undefined && { data }), opts: this.#jobs },
    );
  }

  /** Removes a schedule of either kind; `true` when one was still pending. */
  async #remove(key: string): Promise<boolean> {
    if (await this.#queue.removeJobScheduler(key)) {
      return true;
    }
    // BullMQ answers `remove` with success for a job that does not exist, so the job's state decides.
    // A one-off that already ran is no longer a schedule to cancel.
    const job = await this.#queue.getJob(key);
    const state = job && (await job.getState());
    if (state === undefined || state === "unknown" || state === "completed" || state === "failed") {
      return false;
    }
    return (await this.#queue.remove(key).catch(() => 0)) === 1;
  }

  #report(error: Error): void {
    const context = this.#context;
    if (!context || !this.#environment) {
      return;
    }
    const report = Effect.ignore(context.reportFailure(Cause.fail(error), "task.worker.error"));
    void Effect.runPromise(Effect.provideContext(report, this.#environment)).catch(() => undefined);
  }

  /** Stops pulling, waits for the jobs being processed, then closes what this adapter owns. */
  async #close(): Promise<void> {
    try {
      await this.#worker?.close();
      await this.#queue.close();
    } finally {
      for (const client of this.#owned) {
        client.disconnect();
      }
      if (this.#stopped) {
        Deferred.doneUnsafe(this.#stopped, Effect.void);
      }
    }
  }
}
