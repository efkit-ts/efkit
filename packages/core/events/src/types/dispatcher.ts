import type { InvocationValue } from "@efkit/core/runtime";
import type * as Schema from "effect/Schema";
import type {
  ErrorHandlerOptions,
  EventContext,
  EventLifecycle,
  HandlerClass,
  MiddlewareEntry,
} from "./events.js";

declare const dispatcherSchema: unique symbol;

export interface DispatcherContext<
  S extends Schema.Constraint = Schema.Constraint,
> extends EventContext<Schema.Codec.Encoded<S>, Schema.Schema.Type<S>> {
  readonly [dispatcherSchema]: S;
  readonly handler: HandlerClass;
  payload: Schema.Schema.Type<S>;
}

/** What an `@Action` handler's `handle()` receives: the input as sent, and decoded as `payload`, an instance of the message class. */
export type ActionContext<Message extends Schema.Constraint> = DispatcherContext<Message>;

export interface DispatcherRegistration {
  readonly handler: HandlerClass;
  readonly schema: Schema.Constraint;
}

type NotAny<T> = 0 extends 1 & T ? never : unknown;

/** A pair checks its handler against its schema; a handler class marked `@Action` carries its schema. */
type DispatcherEntry = DispatcherRegistration | HandlerClass;

type CheckedRegistration<R> = R extends HandlerClass
  ? R
  : R extends {
        readonly handler: infer H extends HandlerClass;
        readonly schema: infer S extends Schema.Constraint;
      }
    ? Parameters<InstanceType<H>["handle"]> extends [infer C]
      ? [DispatcherContext<S>] extends [C]
        ? [C] extends [DispatcherContext<S>]
          ? NotAny<C> extends never
            ? never
            : R
          : never
        : never
      : never
    : never;

type CheckedRegistrations<R extends readonly DispatcherEntry[]> = {
  readonly [K in keyof R]: CheckedRegistration<R[K]>;
};

export interface DispatcherOptions<
  R extends readonly DispatcherEntry[],
> extends ErrorHandlerOptions {
  readonly handlers: R & NoInfer<CheckedRegistrations<R>>;
  readonly lifecycle?: EventLifecycle;
  readonly middleware?: readonly MiddlewareEntry[];
}

export type DispatcherInput<H extends HandlerClass> =
  Parameters<InstanceType<H>["handle"]>[0] extends EventContext<infer Input> ? Input : never;

export type DispatcherResult<H extends HandlerClass> = InvocationValue<
  ReturnType<InstanceType<H>["handle"]>
>;
