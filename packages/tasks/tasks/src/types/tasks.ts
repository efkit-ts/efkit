import type { Provider, ServiceClass, Token } from "@efkit/core/contracts";
import type { Adapter, TypedToken } from "@efkit/core/extension";
import type {
  ErrorHandlerOptions,
  EventContext,
  HandlerClass,
  MiddlewareEntry,
} from "@efkit/events";
import type { Schema } from "effect";
import type { Cron } from "effect/Cron";

declare const taskSchema: unique symbol;

/** What a task handler receives: `input` is the JSON as submitted, `payload` what `@Payload` decoded from it. */
export interface TaskContext<S extends Schema.Constraint = Schema.Constraint> extends EventContext<
  unknown,
  Schema.Schema.Type<S>
> {
  readonly [taskSchema]: S;
  payload: Schema.Schema.Type<S>;
}

/** What a `@OnSchedule` handler receives: the application declared no input. */
export interface ScheduleContext extends EventContext<undefined, undefined> {}

export interface TaskSchemas {
  readonly [name: string]: Schema.Constraint;
}

/** A handler whose `handle` takes what a scheduled run receives, and nothing else. */
export type ScheduleHandlerClass = ServiceClass<{
  handle: (context: ScheduleContext) => unknown;
}>;

/** What a caller submits for a task: the encoded type of its schema. */
export type TaskInput<S> = Schema.Codec.Encoded<S>;

type Names<S> = keyof S & string;

/** `[name, input]` for each registry task, so a name pairs only with the input of that task. */
export type TriggerArguments<S> = {
  [K in Names<S>]: readonly [name: K, input: TaskInput<S[K]>];
}[Names<S>];

export interface TaskAdapter<S extends TaskSchemas> {
  /** Submits the task for now. Resolves when the adapter accepted it, not when the task ran. */
  trigger(...args: TriggerArguments<S>): Promise<void>;
}

/** An adapter and how it is provided: what `inProcessTasks()`, `bullMqTasks()` and `agendaTasks()` return. */
export interface TaskAdapterDefinition<S extends TaskSchemas> {
  readonly token: TypedToken<TaskAdapter<S>>;
  readonly provider: Provider<TaskAdapter<S>>;
  /** More the adapter brings, such as its backend's own client under a token; `@UseTasks` provides each one. */
  readonly providers?: readonly Provider[];
}

export interface TaskSchedule {
  /** Names the schedule, so any code, process or later run can replace or cancel it. */
  readonly id: string;
  readonly at?: Date | undefined;
  readonly repeat?: string | Cron | undefined;
  /** The named zone `repeat` is evaluated in; `UTC` by default. */
  readonly timezone?: string | undefined;
}

/** A schedule needs an `id` and a time: `at`, `repeat`, or both. */
export type TaskTiming = TaskSchedule &
  ({ readonly at: Date } | { readonly repeat: string | Cron });

export type ScheduleArguments<S> = {
  [K in Names<S>]: readonly [name: K, schedule: TaskTiming, input: TaskInput<S[K]>];
}[Names<S>];

/** Schedules tasks this registration declared: `createToken<TaskService<typeof taskSchemas>>("tasks")`. */
export interface TaskService<S extends TaskSchemas> {
  /** Runs the task once at `at`, or on `repeat` from `at` or from the call. Resolves with the `id`. */
  scheduleTask(...args: ScheduleArguments<S>): Promise<string>;
  unscheduleTask(id: string): Promise<void>;
}

export interface TaskModuleOptions<S extends TaskSchemas = TaskSchemas>
  extends Adapter<TaskAdapter<S>>, ErrorHandlerOptions {
  readonly token: Token<TaskService<S>>;
  readonly handlers: readonly HandlerClass[];
  readonly schemas: S;
}

export interface UseTasksOptions<S extends TaskSchemas> extends Omit<
  TaskModuleOptions<S>,
  "adapter" | "token"
> {
  readonly adapter: NoInfer<TaskAdapterDefinition<S> | Token<TaskAdapter<S>>>;
  readonly token: NoInfer<Token<TaskService<S>>>;
  /** Hooks into `TaskLifecycle` stages for these handlers. */
  readonly middleware?: readonly MiddlewareEntry[];
}

/* JSON compatibility of encoded types, checked structurally so interfaces also qualify. */

type Primitive = null | boolean | number | string;
type All<T> = [T] extends [never] ? true : [T] extends [true] ? true : false;
type Element<T extends readonly unknown[]> = T[number];

type IsJson<T> = T extends unknown
  ? 0 extends 1 & T
    ? false
    : [T] extends [Primitive]
      ? true
      : T extends readonly unknown[]
        ? [T] extends [Required<T>]
          ? All<IsJson<Element<T>>>
          : All<IsJson<Exclude<Element<T>, undefined>>>
        : T extends (...args: never[]) => unknown
          ? false
          : T extends object
            ? All<{ [K in keyof T]-?: JsonProperty<T, K> }[keyof T]>
            : false
  : never;

type JsonProperty<T extends object, K extends keyof T> = K extends string | number
  ? Record<never, never> extends Pick<T, K>
    ? AllowsUndefined<T, K> extends true
      ? false
      : IsJson<Exclude<T[K], undefined>>
    : IsJson<T[K]>
  : false;

type AllowsUndefined<T extends object, K extends keyof T> =
  Pick<T, K> extends {
    [P in keyof Pick<T, K>]: Exclude<Pick<T, K>[P], undefined>;
  }
    ? false
    : true;

/** `unknown` when every value the schema encodes is JSON data, else `never`. */
type JsonSchema<S> = All<IsJson<Schema.Codec.Encoded<S>>> extends true ? unknown : never;

type JsonRegistry<S extends TaskSchemas> = TaskSchemas & {
  readonly [K in keyof S]: JsonSchema<S[K]>;
};

/** The registry constraint of `inProcessTasks`, `bullMqTasks`, `agendaTasks` and `UseTasks`. */
export type { JsonRegistry };

/** Schedules of `@OnSchedule`: cron first, then the id, zone and first instant. */
export interface OnScheduleOptions {
  /** The schedule's id and persistent key; defaults to the class name. BullMQ and Agenda require one. */
  readonly id?: string;
  /** The named zone the cron is evaluated in; `UTC` by default. */
  readonly timezone?: string;
  /** The first occurrence is the first cron instant at or after this time. */
  readonly startFrom?: Date;
}

/** `inProcessTasks` options. */
export interface InProcessTasksOptions {
  /** How many tasks may wait in the queue; a running task does not count. Default `1024`. */
  readonly maxPending?: number;
}
