import type { MessagingClient } from "@efkit/client";
import { Effect } from "effect";

export class PublisherService {
  constructor(private readonly messages: MessagingClient) {}

  publish(name: string) {
    return Effect.andThen(
      this.messages.publish({
        destination: "efkit-orders",
        type: "created",
        data: { name },
      }),
      this.messages.publish({
        destination: "efkit-audit",
        type: "published",
        data: `Published ${name}`,
      }),
    );
  }
}
