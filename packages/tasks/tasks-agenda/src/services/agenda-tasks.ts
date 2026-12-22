import type {
  DeclaredSchedule,
  PreparedSchedule,
  TaskAdapter,
  TaskJob,
  TaskSchemas,
  TaskStartContext,
  TaskWorker,
} from "@efkit/tasks";
import type { AgendaBackend } from "agenda";
import type { Context, Scope } from "effect";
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
import { Agenda } from "agenda";
import { Cause, Deferred, Effect } from "effect";
import type { AgendaJobOptions } from "../types/agenda.js";

/** What a declared schedule stores beside its job, to recognize an identical registration. */
interface ScheduleMarker {
  readonly id: string;
  readonly cron: string;
  readonly timezone: string;
  readonly startFrom: number | null;
}

const sameMarker = (stored: unknown, marker: ScheduleMarker): boolean => {
  const found = (stored as { schedule?: Partial<ScheduleMarker> } | null)?.schedule;
  return (
    found?.id === marker.id &&
    found.cron === marker.cron &&
    found.timezone === marker.timezone &&
    (found.startFrom ?? null) === marker.startFrom
  );
};

/**
 * Runs tasks through Agenda over a backend the application owns: one Agenda instance defines a job per task
 * and declared schedule, and one for the schedules `scheduleTask` creates. Jobs survive a restart and may run
 * more than once.
 */
export class AgendaTasks implements TaskAdapter<TaskSchemas>, TaskWorker {
  readonly #gate = new TaskGate();
  readonly #backend: AgendaBackend;
  readonly #jobs: AgendaJobOptions;
  readonly #processEvery: string | number | undefined;
  /** The single job name of every schedule `scheduleTask` creates; `data.id` tells them apart. */
  readonly #scheduled: string;
  readonly #state: {
    connecting?: Promise<void>;
    agenda?: Agenda;
    context?: TaskStartContext;
    environment?: Context.Context<never>;
    stopped?: Deferred.Deferred<void, never>;
    closing?: Promise<void>;
  } = {};

  constructor(
    readonly namespace: string,
    backend: AgendaBackend,
    jobs: AgendaJobOptions = {},
    processEvery?: string | number,
  ) {
    if (!isTaskName(namespace)) {
      throw new TypeError(
        `agendaTasks needs a namespace of letters, digits, "_", "." and "-": ${String(namespace)}`,
      );
    }
    this.#backend = backend;
    this.#jobs = jobs;
    this.#processEvery = processEvery;
    this.#scheduled = `efkit-scheduled-${namespace.length}-${namespace}`;
  }

  /**
   * The adapter's Agenda instance over the application's backend, which the adapter connects on first use
   * and never disconnects. Do not start or stop it yourself.
   */
  get agenda(): Agenda {
    if (!this.#state.agenda) {
      const agenda = new Agenda({
        backend: this.#shared(),
        ...(this.#processEvery !== undefined && { processEvery: this.#processEvery }),
      });
      agenda.on("error", (error) => this.#report(error));
      this.#state.agenda = agenda;
    }
    return this.#state.agenda;
  }

  trigger(name: string, input: unknown): Promise<void> {
    return submitToBackend(
      this.#gate,
      () => this.#state.context?.plan,
      name,
      input,
      (snapshot) => this.agenda.now(this.#manual(name), snapshot).then(() => undefined),
    );
  }

  schedule(schedule: PreparedSchedule): Promise<void> {
    return this.#request(async () => {
      const { id, task, input, repeat, first } = schedule;
      if (repeat !== undefined) {
        assertPortableCron(repeat, id);
      }
      const agenda = this.agenda;
      // Removing first also clears the repeat of a schedule that becomes a one-off.
      await agenda.cancel({ name: this.#scheduled, data: { id } });
      const job = agenda.create(this.#scheduled, { id, task, input }).unique({ "data.id": id });
      if (repeat === undefined) {
        job.schedule(new Date(first));
      } else {
        job.startDate(new Date(first));
        job.repeatEvery(repeat.text, { timezone: repeat.timezone, skipImmediate: true });
      }
      await job.save();
    });
  }

  unschedule(id: string): Promise<void> {
    return this.#request(async () => {
      const agenda = this.agenda;
      const { jobs } = await agenda.queryJobs({ name: this.#scheduled, data: { id } });
      // A one-off that already ran is no longer a schedule to cancel.
      const pending = jobs.some((job) => job.state !== "completed" && job.state !== "failed");
      await agenda.cancel({ name: this.#scheduled, data: { id } });
      if (!pending) {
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

  start = (
    context: TaskStartContext,
  ): Effect.Effect<Effect.Effect<void, unknown>, unknown, Scope.Scope> =>
    Effect.gen({ self: this }, function* () {
      this.#state.environment = yield* Effect.context<never>();
      this.#state.context = context;
      this.#state.stopped = Deferred.makeUnsafe<void, never>();
      const stopped: Deferred.Deferred<void, never> = this.#state.stopped;
      // The task scope runs it after a failed startup and at shutdown; `stop` has run it before EventBus stops.
      yield* Effect.addFinalizer(() => Effect.promise(() => this.#shutdown()));
      // Startup awaits the backend, the definitions and the schedules declared at bootstrap.
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      yield* Effect.tryPromise({ try: () => this.#open(context), catch: (error) => error });
      return Effect.gen({ self: this }, function* () {
        yield* context.ready.pipe(
          Effect.catchCause((cause) => context.reportFailure(cause, "task.ready")),
        );
        // Agenda looks for due jobs only from here on.
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        yield* Effect.tryPromise({ try: () => this.agenda.start(), catch: (error) => error });
        this.#gate.open();
        yield* Deferred.await(stopped);
      });
    });

  #manual(name: string): string {
    return `efkit-task-${this.namespace.length}-${this.namespace}-${name.length}-${name}`;
  }

  #connect(): Promise<void> {
    this.#state.connecting ??= this.#backend.connect();
    return this.#state.connecting;
  }

  /**
   * The application's backend as Agenda sees it: connected on first storage use, once, and never disconnected
   * by Agenda. Agenda connects as it is constructed and does not handle a rejection; storage calls and `start`
   * fail with it instead, and a process that never uses storage never connects.
   */
  #shared(): AgendaBackend {
    const backend = this.#backend;
    const repository = backend.repository;
    return {
      name: backend.name,
      repository: new Proxy(repository, {
        get: (target, key) => {
          const value: unknown = Reflect.get(target, key);
          return typeof value === "function"
            ? async (...args: unknown[]) => {
                await this.#connect();
                return Reflect.apply(value, target, args);
              }
            : value;
        },
      }),
      notificationChannel: backend.notificationChannel,
      logger: backend.logger,
      ownsConnection: false,
      connect: () => Promise.resolve(),
      disconnect: () => Promise.resolve(),
    };
  }

  /** Waits for admission, then keeps the gate's verdict if it closed while the request was waiting. */
  async #request(change: () => Promise<void>): Promise<void> {
    await this.#gate.wait();
    this.#gate.assertOpen();
    await change();
  }

  /** Connects, defines a job per task and schedule, and registers the declared schedules. */
  async #open(context: TaskStartContext): Promise<void> {
    await this.#connect();
    const agenda = this.agenda;
    const define = (name: string, job: (data: unknown) => TaskJob, removeOnComplete = false) => {
      if (agenda.definitions[name]) {
        throw new Error(`Agenda already defines the job ${name}`);
      }
      agenda.define(
        name,
        (record) =>
          dispatchToBackend(context.dispatch, job(record.attrs.data), this.#state.environment!),
        { ...this.#jobs, removeOnComplete },
      );
    };
    for (const name of context.plan.tasks.keys()) {
      define(this.#manual(name), (input) => ({ kind: "task", name, input }));
    }
    for (const declared of context.plan.schedules) {
      assertPortableCron(declared.cron, declared.id);
      define(taskBackendKeys.schedule(this.namespace, declared.id), () => ({
        kind: "schedule",
        id: declared.id,
      }));
    }
    define(
      this.#scheduled,
      (data) => {
        const id = (data as { id?: unknown } | null)?.id;
        return backendJob(
          this.namespace,
          taskBackendKeys.scheduled(this.namespace, typeof id === "string" ? id : ""),
          data,
        );
      },
      true,
    );
    await Promise.all(context.plan.schedules.map((declared) => this.#declare(agenda, declared)));
  }

  /**
   * Upserts a declared schedule as Agenda's single job of its name, first due at its first cron instant.
   * A duplicate-key error from a concurrent identical registration counts as success once the stored
   * definition is read back and matches.
   */
  async #declare(agenda: Agenda, declared: DeclaredSchedule): Promise<void> {
    const name = taskBackendKeys.schedule(this.namespace, declared.id);
    const { text, timezone, cron } = declared.cron;
    const marker: ScheduleMarker = {
      id: declared.id,
      cron: text,
      timezone,
      startFrom: declared.startFrom ?? null,
    };
    const first = firstOccurrence(cron, Date.now(), declared.startFrom);
    try {
      await agenda.every(
        text,
        name,
        { schedule: marker },
        { timezone, skipImmediate: true, startDate: new Date(first) },
      );
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== 11000) {
        throw error;
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        const { jobs } = await agenda.queryJobs({ name });
        const stored = jobs.find((job) => job.type === "single");
        if (stored) {
          if (sameMarker(stored.data, marker)) {
            return;
          }
          throw new InvalidTaskSchedule({
            message: `Schedule ${declared.id} is stored with another definition under ${name}`,
          });
        }
      }
      throw error;
    }
  }

  #report(error: Error): void {
    const context = this.#state.context;
    if (!context || !this.#state.environment) {
      return;
    }
    const report = Effect.ignore(context.reportFailure(Cause.fail(error), "task.worker.error"));
    void Effect.runPromise(Effect.provideContext(report, this.#state.environment)).catch(
      () => undefined,
    );
  }

  readonly #shutdown = (): Promise<void> => (this.#state.closing ??= this.#close());

  /** Stops looking for jobs, waits for the running ones and releases the others; the backend stays open. */
  async #close(): Promise<void> {
    try {
      await this.#state.agenda?.drain({ closeConnection: false });
    } finally {
      if (this.#state.stopped) {
        Deferred.doneUnsafe(this.#state.stopped, Effect.void);
      }
    }
  }
}
