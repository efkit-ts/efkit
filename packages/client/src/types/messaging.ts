import type { Effect } from "effect";

export type MessageBytes = string | Uint8Array | null;
export type MessageHeaders = Readonly<
  Record<string, string | Uint8Array | readonly (string | Uint8Array)[] | undefined>
>;

export interface MessagingCodec<T = unknown> {
  encode(value: T): MessageBytes;
  decode(value: Uint8Array | null): T;
}

export type MessagingPublication<Channels extends object = Record<string, unknown>> = {
  [D in keyof Channels & string]: {
    readonly destination: D;
    readonly payload: Channels[D];
    readonly key?: MessageBytes;
    readonly headers?: MessageHeaders;
  };
}[keyof Channels & string];

/** The raw outbound step of a transport: a record already encoded by a codec. */
export type MessagingPublish = (
  message: Omit<MessagingPublication, "payload"> & { readonly value: MessageBytes },
) => Effect.Effect<void, unknown>;

/** What an application holds to publish messages: no consumer, group or subscription is involved. */
export interface MessagingClient<Channels extends object = Record<string, unknown>> {
  publish(message: MessagingPublication<Channels>): Effect.Effect<void, unknown>;
}
