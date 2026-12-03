import { Clock, Scope } from "effect";
import { Cause, Duration, Effect, Exit, Fiber, Queue, Schedule } from "effect";
import type { NormalizedCron, TaskJob } from "../types/task-plan.js";
import type { PreparedSchedule, TaskStartContext, TaskWorker } from "../types/task-worker.js";
import type {
  InProcessTasksOptions,
  TaskAdapter,
  TaskSchemas,
  TriggerArguments,
} from "../types/tasks.js";
import { InvalidTaskInput } from "../errors/invalid-task-input.js";
import { TaskQueueFull } from "../errors/task-queue-full.js";
import { TaskUnavailable } from "../errors/task-unavailable.js";
import { UnknownTaskSchedule } from "../errors/unknown-task-schedule.js";
import { UnknownTask } from "../errors/unknown-task.js";
import { firstOccurrence } from "../lib/first-occurrence.js";
import { snapshotJson } from "../lib/json-input.js";
import { TaskGate } from "./task-gate.js";

type Settle = (result: PromiseSettledResult<void>) => void;

type Request =
  | { readonly kind: "arm"; readonly schedule: PreparedSchedule }
  | { readonly kind: "cancel"; readonly id: string };

type Control = Request & { readonly settle: Settle };

type TaskJobInput = Extract<TaskJob, { readonly kind: "task" }>;

const DEFAULT_MAX_PENDING = 1024;

function capacity(options: InProcessTasksOptions): number {
  const limit = options.maxPending ?? DEFAULT_MAX_PENDING;
  if (!Number.isSafeInteger(limit) || limit <= 0) {
    throw new RangeError("maxPending must be a positive safe-integer");
  }
  return limit;
}

function jobLabel(job: TaskJob): string {
  return job.kind === "task" ? job.name : job.id;
}

/**
 * Runs tasks in this process: a bounded FIFO with one worker, and timers for schedules. Nothing survives a
 * restart, occurrences may wait behind one another, and a failed task is not retried.
 */
export class InProcessTasks<S extends TaskSchemas = TaskSchemas>
  implements TaskAdapter<S>, TaskWorker
{
  readonly #limit: number;
  readonly #gate = new TaskGate();
  /** One timer per schedule created with `scheduleTask`, by id. */
  readonly #timers = new Map<string, Fiber.Fiber<void, unknown>>();
  #jobs: Queue.Queue<TaskJob, Cause.Done> | undefined;
  #controls: Queue.Queue<Control> | undefined;
  #context: TaskStartContext | undefined;
  #stopped: Promise<void> | undefined;

  constructor(readonly options: Readonly<InProcessTasksOptions> = {}) {
    this.#limit = capacity(options);
  }

  trigger = (...args: TriggerArguments<S>): Promise<void> => {
    const [name, input] = args;
    const snapshot = snapshotJson(input);
    if (!snapshot.valid) {
      return Promise.reject(new InvalidTaskInput({ message: snapshot.reason }));
    }
    return this.#submit({ kind: "task", name, input: snapshot.value });
  };

  schedule(schedule: PreparedSchedule): Promise<void> {
    return this.#request({ kind: "arm", schedule });
  }

  unschedule(id: string): Promise<void> {
    return this.#request({ kind: "cancel", id });
  }

  reject(cause: unknown): void {
    this.#gate.close(cause);
  }

  stop(): Promise<void> {
    this.#gate.close(new TaskUnavailable({ message: "The task adapter is stopping" }));
    if (this.#jobs) {
      Queue.endUnsafe(this.#jobs);
    }
    return this.#stopped ?? Promise.resolve();
  }

  start = (
    context: TaskStartContext,
  ): Effect.Effect<Effect.Effect<void, unknown>, unknown, Scope.Scope> =>
    Effect.gen({ self: this }, function* () {
      const scope = yield* Effect.scope;
      const clock = yield* Clock.Clock;
      const jobs = yield* Queue.bounded<TaskJob, Cause.Done>(this.#limit);
      const controls = yield* Queue.unbounded<Control>();
      let stopped: () => void = () => {};
      yield* Effect.sync(() => {
        this.#jobs = jobs;
        this.#controls = controls;
        this.#context = context;
        this.#stopped = new Promise<void>((resolve) => {
          stopped = resolve;
        });
      });
      yield* Effect.forkIn(this.#controller(controls, scope, clock), scope);
      // Accepted from now on. Nothing is dispatched before the application is ready.
      this.#gate.open();
      return Effect.gen({ self: this }, function* () {
        yield* context.ready.pipe(
          Effect.catchCause((cause) => context.reportFailure(cause, "task.ready")),
        );
        for (const declared of context.plan.schedules) {
          const first = firstOccurrence(
            declared.cron.cron,
            clock.currentTimeMillisUnsafe(),
            declared.startFrom,
          );
          yield* Effect.forkIn(
            this.#timer(declared.cron, { kind: "schedule", id: declared.id }, first, clock),
            scope,
          );
        }
        yield* Effect.ensuring(this.#work(jobs, context), Effect.sync(stopped));
      });
    });

  /** Resolves when the job waits in the queue; a full queue rejects before acceptance. */
  async #submit(job: TaskJobInput): Promise<void> {
    await this.#gate.wait();
    this.#gate.assertOpen();
    if (!this.#context!.plan.tasks.has(job.name)) {
      throw new UnknownTask({ name: job.name });
    }
    if (!Queue.offerUnsafe(this.#jobs!, job)) {
      this.#gate.assertOpen();
      throw new TaskQueueFull({ task: job.name, limit: this.#limit });
    }
  }

  /** Hands one schedule change to the controller fiber, which runs in the worker's runtime. */
  async #request(request: Request): Promise<void> {
    await this.#gate.wait();
    return new Promise<void>((resolve, reject) => {
      const settle: Settle = (result) =>
        result.status === "fulfilled" ? resolve() : reject(result.reason);
      if (!Queue.offerUnsafe(this.#controls!, { ...request, settle })) {
        reject(new TaskUnavailable({ message: "The task adapter is stopping" }));
      }
    });
  }

  /** Arms and cancels the timers of `scheduleTask`, on the worker's clock. */
  #controller(controls: Queue.Queue<Control>, scope: Scope.Scope, clock: Clock.Clock) {
    return Effect.gen({ self: this }, function* () {
      while (true) {
        const { settle, ...request } = yield* Queue.take(controls);
        if (request.kind === "cancel") {
          const timer = this.#timers.get(request.id);
          if (timer === undefined) {
            settle({ status: "rejected", reason: new UnknownTaskSchedule({ id: request.id }) });
            continue;
          }
          this.#timers.delete(request.id);
          yield* Fiber.interrupt(timer);
          settle({ status: "fulfilled", value: undefined });
          continue;
        }
        const { schedule } = request;
        const previous = this.#timers.get(schedule.id);
        if (previous !== undefined) {
          this.#timers.delete(schedule.id);
          yield* Fiber.interrupt(previous);
        }
        const timer = yield* Effect.forkIn(
          this.#timer(
            schedule.repeat,
            { kind: "task", name: schedule.task, input: schedule.input },
            schedule.first,
            clock,
          ),
          scope,
        );
        this.#timers.set(schedule.id, timer);
        settle({ status: "fulfilled", value: undefined });
      }
    });
  }

  /**
   * Waits for the first eligible instant, then enqueues once, or at each following cron instant when the
   * schedule repeats. A timer that wakes late does not replay the instants it slept through.
   */
  #timer(
    repeat: NormalizedCron | undefined,
    job: TaskJob,
    first: number,
    clock: Clock.Clock,
  ): Effect.Effect<void, unknown> {
    return Effect.gen({ self: this }, function* () {
      const wait = first - clock.currentTimeMillisUnsafe();
      if (wait > 0) {
        yield* Effect.sleep(Duration.millis(wait));
      }
      // `Effect.repeat` runs its effect once before the schedule's first interval.
      if (repeat === undefined) {
        yield* this.#occurrence(job);
        return;
      }
      yield* Effect.repeat(this.#occurrence(job), Schedule.cron(repeat.cron));
    });
  }

  /** A scheduled occurrence joins the queue of manual tasks, or is reported and skipped when it is full. */
  #occurrence(job: TaskJob): Effect.Effect<void> {
    return Effect.suspend(() => {
      if (this.#gate.status === "closed") {
        return Effect.void;
      }
      if (Queue.offerUnsafe(this.#jobs!, job)) {
        return Effect.void;
      }
      const report = Effect.ignore(
        this.#context!.reportFailure(
          Cause.fail(new TaskQueueFull({ task: jobLabel(job), limit: this.#limit })),
          "task.schedule.enqueue",
        ),
      );
      return Effect.andThen(
        report,
        Effect.logError("A scheduled task occurrence was dropped: the queue is full").pipe(
          Effect.annotateLogs({ task: jobLabel(job), limit: this.#limit }),
        ),
      );
    });
  }

  /** One job at a time, in FIFO order, until the queue is ended and drained. */
  #work(jobs: Queue.Queue<TaskJob, Cause.Done>, context: TaskStartContext): Effect.Effect<void> {
    return Effect.gen(function* () {
      while (true) {
        const next = yield* Effect.exit(Queue.take(jobs));
        if (Exit.isFailure(next)) {
          return;
        }
        // A handler's failure was reported and does not stop the worker; only interruption does.
        const exit = yield* Effect.exit(context.dispatch(next.value));
        if (Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)) {
          return;
        }
      }
    });
  }
}
