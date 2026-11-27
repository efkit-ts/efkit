import type { KafkaPublication, KafkaPublisher } from "@effex/client-kafka";
import { Effect } from "effect";

export class PublisherService {
  constructor(
    private readonly orders: KafkaPublisher<KafkaPublication<{ eventName: string; name: string }>>,
    private readonly audit: KafkaPublisher,
  ) {}

  publish(name: string) {
    return Effect.andThen(
      this.orders.publish({
        topic: "effex-orders",
        payload: { eventName: "created", name },
      }),
      this.audit.publish({ topic: "effex-audit", messages: [{ value: `Published ${name}` }] }),
    );
  }
}
