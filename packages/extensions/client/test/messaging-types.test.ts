import type { MessagingClient } from "@efkit/client";
import { interceptMessagingClient, JsonMessageCodec, messagingClient } from "@efkit/client";
import { Effect } from "effect";
import { describe, expectTypeOf, it } from "vitest";

interface Channels {
  "orders.created": { id: string };
  "orders.cancelled": { reason: string };
}

describe("messaging channel types", () => {
  it("pairs each destination with its payload", () => {
    expectTypeOf<Parameters<MessagingClient<Channels>["publish"]>[0]>().toEqualTypeOf<
      | {
          readonly destination: "orders.created";
          readonly type: string;
          readonly data: { id: string };
          readonly source?: string;
          readonly correlationid?: string;
          readonly causationid?: string;
          readonly key?: string | Uint8Array | null;
          readonly headers?: import("@efkit/client").MessageHeaders;
        }
      | {
          readonly destination: "orders.cancelled";
          readonly type: string;
          readonly data: { reason: string };
          readonly source?: string;
          readonly correlationid?: string;
          readonly causationid?: string;
          readonly key?: string | Uint8Array | null;
          readonly headers?: import("@efkit/client").MessageHeaders;
        }
    >();
  });

  it("preserves channel types through creation and interception", () => {
    const client = messagingClient<Channels>(() => Effect.void, JsonMessageCodec);
    const intercepted = interceptMessagingClient(client, (message, send) => send(message));
    expectTypeOf(intercepted).toEqualTypeOf<MessagingClient<Channels>>();
  });
});

function checked(
  client: MessagingClient<Channels>,
  untyped: MessagingClient,
  destination: "orders.created" | "orders.cancelled",
) {
  const first = client.publish({
    destination: "orders.created",
    type: "created",
    data: { id: "1" },
  });
  const second = client.publish({
    destination: "orders.cancelled",
    type: "created",
    data: { reason: "test" },
  });
  // @ts-expect-error Unknown destination.
  const unknown = client.publish({ destination: "other", type: "created", data: { id: "1" } });
  const wrong = client.publish({
    destination: "orders.created",
    type: "created",
    // @ts-expect-error Data belongs to a different channel.
    data: { reason: "test" },
  });
  // @ts-expect-error A union destination cannot be paired with only one channel's payload.
  const ambiguous = client.publish({ destination, type: "created", data: { id: "1" } });
  const free = untyped.publish({ destination: "anything", type: "anything", data: { value: 42 } });
  return [first, second, unknown, wrong, ambiguous, free];
}
void checked;
