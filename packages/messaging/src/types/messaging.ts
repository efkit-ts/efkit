import type { ServiceClass, Token } from "@effex/core/contracts";
import type { EventContext, EventHandler } from "@effex/events";
import type { Effect, Scope } from "effect";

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
  ): Effect.Effect<Effect.Effect<void, unknown>, unknown, Scope.Scope>;
}

export interface MessagingClient<T = unknown> {
  publish(message: MessagingPublication<T>): Effect.Effect<void, unknown>;
}

export interface MessagingEventContext<
  T = unknown,
  R extends MessagingRecord = MessagingRecord,
> extends EventContext<T> {
  readonly message: T;
  readonly record: R;
}

export interface MessagingEventHandler<T = unknown, R = unknown> extends EventHandler<
  MessagingEventContext<T>,
  R
> {}

export interface MessagingModuleOptions<T = unknown> {
  readonly adapter: Token<MessagingAdapter>;
  readonly client: Token<MessagingClient<T>>;
  readonly handlers: readonly ServiceClass<MessagingEventHandler>[];
  readonly codec: MessagingCodec<T>;
}
