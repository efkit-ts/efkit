import type { ModuleClass } from "@effex/core/contracts";
import type { Adapter } from "@effex/core/extension";
import type {
  ErrorHandlerOptions,
  EventBus,
  EventContext,
  EventHandler,
  HandlerClass,
} from "@effex/events";
import type { Cause, Effect, Schema, Scope } from "effect";

export type MessageBytes = string | Uint8Array | null;
export type MessageHeaders = Readonly<
  Record<string, string | Uint8Array | readonly (string | Uint8Array)[] | undefined>
>;

export interface MessagingCodec<T = unknown> {
  encode(value: T): MessageBytes;
  decode(value: Uint8Array | null): T;
}

export interface MessagingRecord {
  readonly destination: string;
  readonly value: Uint8Array | null;
  readonly key?: Uint8Array | null;
  readonly headers?: MessageHeaders;
}

export interface MessagingPublication<T = unknown> {
  readonly destination: string;
  readonly payload: T;
  readonly key?: MessageBytes;
  readonly headers?: MessageHeaders;
}

/** What a transport that dispatches for itself needs in order to start serving. */
export interface MessagingConsumeContext {
  readonly bus: EventBus;
  readonly owner: ModuleClass;
  readonly handlers: readonly HandlerClass[];
  /** Settles when the application is ready to handle messages. */
  readonly ready: Effect.Effect<void, unknown>;
}

/** The raw outbound step of a transport: a record already encoded by a codec. */
export type MessagingPublish = (
  message: Omit<MessagingPublication, "payload"> & { readonly value: MessageBytes },
) => Effect.Effect<void, unknown>;

/**
 * The inbound side of a transport. `consume` starts it: it listens, delivers records to
 * `dispatch`, and runs until its scope closes. A transport that also publishes implements
 * `ClientAdapter` on the same class (see `@effex/client`) and shares this connection.
 */
export interface MessagingAdapter {
  /** The codec this transport speaks natively. Used when the options name none. */
  readonly codec?: MessagingCodec;
  consume(
    dispatch: (record: MessagingRecord) => Effect.Effect<void, unknown>,
    reportError?: MessagingErrorReporter,
    context?: MessagingConsumeContext,
  ): Effect.Effect<Effect.Effect<void, unknown>, unknown, Scope.Scope>;
}

/** For adapter-owned record steps only. Dispatch failures have already been reported. */
export type MessagingErrorReporter = (
  cause: Cause.Cause<unknown>,
  step: string,
) => Effect.Effect<never, unknown>;

export interface MessagingClient<T = unknown> {
  publish(message: MessagingPublication<T>): Effect.Effect<void, unknown>;
}

export interface MessagingDeliveryContext<
  R extends MessagingRecord = MessagingRecord,
  I = R,
> extends EventContext<I> {
  readonly record: R;
}

export interface MessagingEventContext<
  T = unknown,
  R extends MessagingRecord = MessagingRecord,
> extends MessagingDeliveryContext<R, T> {
  readonly parent?: MessagingDeliveryContext<R>;
  readonly message: T;
}

export interface MessagingEventHandler<T = unknown, R = unknown> extends EventHandler<
  MessagingEventContext<T>,
  R
> {}

export interface MessagingModuleOptions<T = unknown>
  extends Adapter<MessagingAdapter>, ErrorHandlerOptions {
  /** The transport decides the context its handlers receive. */
  readonly handlers: readonly HandlerClass[];
  readonly codec?: MessagingCodec<T>;
  readonly envelope?: Schema.Constraint;
}
