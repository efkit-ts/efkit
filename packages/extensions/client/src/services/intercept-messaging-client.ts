import type { Effect } from "effect";
import type { MessagingClient, MessagingPublication } from "../types/messaging.js";

/**
 * Routes a messaging client's publications through `call`, the outbound lifecycle `UseClient`
 * provides: middleware sees and may rewrite the publication before it is encoded and sent.
 */
export function interceptMessagingClient<Channels extends object = Record<string, unknown>>(
  client: MessagingClient<Channels>,
  call: <E>(
    publication: MessagingPublication<Channels>,
    send: (publication: MessagingPublication<Channels>) => Effect.Effect<void, E>,
  ) => Effect.Effect<void, E>,
): MessagingClient<Channels> {
  return {
    publish: (publication) => call(publication, (message) => client.publish(message)),
  };
}
