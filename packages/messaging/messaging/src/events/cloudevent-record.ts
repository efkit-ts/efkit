import type { CloudEvent } from "@efkit/events";
import { CloudEventCodec } from "@efkit/events";
import type { MessagingRecord } from "../types/messaging.js";

/**
 * Builds the structured-mode CloudEvents record a transport delivers when it
 * knows an event's name and data but carries no envelope of its own, such as
 * a Socket.IO event. The envelope is the record's value, exactly as a
 * publishing application would send it.
 *
 * @param source The CloudEvents `source` naming the transport that delivered the event.
 */
export function cloudEventRecord(
  destination: string,
  event: { readonly eventName: string; readonly data: unknown },
  prefix: string,
  source: string,
): MessagingRecord {
  const envelope: CloudEvent = CloudEventCodec.create(event, prefix, source);
  return {
    destination,
    value: new TextEncoder().encode(JSON.stringify(envelope)),
  };
}
