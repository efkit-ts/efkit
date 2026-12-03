import type { Cause, Effect, Scope } from "effect";
import type { NormalizedCron, TaskJob, TaskPlan } from "./task-plan.js";

/** A schedule `scheduleTask` created, normalized and validated before the adapter sees it. */
export interface PreparedSchedule {
  readonly id: string;
  readonly task: string;
  /** The validated JSON snapshot of the input. */
  readonly input: unknown;
  /** `undefined` for a schedule that runs once. */
  readonly repeat: NormalizedCron | undefined;
  /** The first instant the schedule may fire, in epoch milliseconds. */
  readonly first: number;
}

export interface TaskStartContext {
  readonly plan: TaskPlan;
  /** Runs one job through this registration's handler lifecycle in a new scope; fails without acknowledging on failure. */
  readonly dispatch: (job: TaskJob) => Effect.Effect<void, unknown>;
  /** Reports a failure of the adapter itself to the owner's error handlers, then fails with it. */
  readonly reportFailure: (
    cause: Cause.Cause<unknown>,
    step: string,
  ) => Effect.Effect<never, unknown>;
  /** Settles when the application is ready to process work. */
  readonly ready: Effect.Effect<void, unknown>;
}

/** What `TaskModule` needs from an adapter besides the public `trigger`. */
export interface TaskWorker {
  /**
   * Acquires the adapter's resources in the given scope, including the schedules declared at bootstrap,
   * and returns the effect that delivers until `stop`; it waits for `ready` first. Startup awaits the
   * acquisition, so an acquisition failure fails startup, and runs the returned effect in the background.
   */
  start(
    context: TaskStartContext,
  ): Effect.Effect<Effect.Effect<void, unknown>, unknown, Scope.Scope>;
  /** Creates the schedule, or replaces the one with the same id; resolves when the backend accepted it. */
  schedule(schedule: PreparedSchedule): Promise<void>;
  /** Cancels the schedule with that id; rejects when this registration has none. */
  unschedule(id: string): Promise<void>;
  /** Accepts no work from now on: later submissions reject with `cause`. */
  reject(cause: unknown): void;
  /** Stops accepting work, drains what was accepted, and resolves when no handler of this worker runs. */
  stop(): Promise<void>;
}
