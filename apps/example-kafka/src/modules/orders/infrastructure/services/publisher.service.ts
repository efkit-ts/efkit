import type { MessagingClient } from "@effex/messaging";
import { Effect } from "effect";

export class PublisherService {
  constructor(private readonly messages: MessagingClient) {}

  publish(name: string) {
    return Effect.andThen(
      this.messages.publish({
        destination: "effex-orders",
        payload: { eventName: "created", name },
      }),
      this.messages.publish({ destination: "effex-audit", payload: `Published ${name}` }),
    );
  }
}
