import type { MessageBytes, MessageHeaders } from "@efkit/utils";
import type { Effect } from "effect";

/**
 * One outbound event: a CloudEvents 1.0 envelope whose `type` selects the
 * consumer's handler and whose `data` is the payload.
 */
export type MessagingPublication<Channels extends object = Record<string, unknown>> = {
  [D in keyof Channels & string]: {
    readonly destination: D;
    /** The event name the consumer's handler declares; the envelope's `type` adds the application prefix and `messaging`. */
    readonly type: string;
    /** The CloudEvents `data`. */
    readonly data: Channels[D];
    /** The CloudEvents `source`; defaults to the publishing application. */
    readonly source?: string;
    /** The chain this event belongs to; defaults to the correlation of the event being handled. */
    readonly correlationid?: string;
    /** The `id` of the event that caused this one; defaults to the event being handled. */
    readonly causationid?: string;
    readonly key?: MessageBytes;
    readonly headers?: MessageHeaders;
  };
}[keyof Channels & string];

/**
 * The raw outbound step of a transport: a destination, a record the codec already encoded, and
 * the transport's own routing. The CloudEvents envelope is inside `value`.
 */
export type MessagingPublish = (message: {
  readonly destination: string;
  readonly value: MessageBytes;
  readonly key?: MessageBytes;
  readonly headers?: MessageHeaders;
}) => Effect.Effect<void, unknown>;

/** What an application holds to publish messages: no consumer, group or subscription is involved. */
export interface MessagingClient<Channels extends object = Record<string, unknown>> {
  publish(message: MessagingPublication<Channels>): Effect.Effect<void, unknown>;
}
