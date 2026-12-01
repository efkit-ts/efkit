import type { Effect } from "effect";
import type { MessagingClient, MessagingPublication } from "../types/messaging.js";

/**
 * Routes a messaging client's publications through `call`, the outbound lifecycle `UseClient`
 * provides: middleware sees and may rewrite the publication before it is encoded and sent.
 */
export function interceptMessagingClient<T>(
  client: MessagingClient<T>,
  call: <E>(
    publication: MessagingPublication<T>,
    send: (publication: MessagingPublication<T>) => Effect.Effect<void, E>,
  ) => Effect.Effect<void, E>,
): MessagingClient<T> {
  return {
    publish: (publication) => call(publication, (message) => client.publish(message)),
  };
}
