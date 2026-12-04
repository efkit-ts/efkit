import type { MessagingClient } from "@efkit/client";
import { Effect } from "effect";

export class PublisherService {
  constructor(private readonly messages: MessagingClient) {}

  publish(name: string) {
    return Effect.andThen(
      this.messages.publish({
        destination: "efkit-orders",
        payload: { eventName: "created", name },
      }),
      this.messages.publish({ destination: "efkit-audit", payload: `Published ${name}` }),
    );
  }
}
