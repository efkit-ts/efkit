import type { ServiceClass, Token } from "@effex/core/contracts";
import type {
  ErrorHandlerOptions,
  EventContext,
  EventErrorContext,
  EventHandler,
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

export interface MessagingAdapter {
  publish(
    message: Omit<MessagingPublication, "payload"> & { readonly value: MessageBytes },
  ): Effect.Effect<void, unknown>;
  consume(
    dispatch: (record: MessagingRecord) => Effect.Effect<void, unknown>,
    reportError?: MessagingErrorReporter,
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

export interface MessagingModuleOptions<T = unknown> extends ErrorHandlerOptions {
  readonly adapter: Token<MessagingAdapter>;
  readonly client: Token<MessagingClient<T>>;
  readonly handlers: readonly ServiceClass<
    MessagingEventHandler | EventHandler<EventErrorContext>
  >[];
  readonly codec: MessagingCodec<T>;
  readonly envelope?: Schema.Constraint;
}
