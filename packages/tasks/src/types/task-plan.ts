import type { ModuleClass } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import type { Schema } from "effect";
import type { Cron } from "effect/Cron";

/** A cron expression, the named zone it is evaluated in, and the text persistent backends parse. */
export interface NormalizedCron {
  readonly cron: Cron;
  readonly text: string;
  readonly timezone: string;
}

export interface TaskEntry {
  readonly name: string;
  readonly handler: HandlerClass;
  readonly schema: Schema.Constraint;
}

export interface DeclaredSchedule {
  readonly id: string;
  readonly handler: HandlerClass;
  readonly cron: NormalizedCron;
  /** Epoch milliseconds of `startFrom`; `undefined` when the declaration has none. */
  readonly startFrom: number | undefined;
}

/** What one `@UseTasks` registration declares, validated and immutable. */
export interface TaskPlan {
  readonly owner: ModuleClass;
  readonly handlers: readonly HandlerClass[];
  readonly tasks: ReadonlyMap<string, TaskEntry>;
  readonly schedules: readonly DeclaredSchedule[];
  /** Declared ids and runtime schedule ids share this namespace. */
  readonly scheduleIds: ReadonlySet<string>;
  /** The application's `app.timezone`: the zone of every schedule that names none. */
  readonly timezone: string | undefined;
}

export type TaskJob =
  | { readonly kind: "task"; readonly name: string; readonly input: unknown }
  | { readonly kind: "schedule"; readonly id: string };
