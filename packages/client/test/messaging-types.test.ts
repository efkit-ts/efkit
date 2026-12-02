import type { MessagingClient } from "@effex/client";
import { interceptMessagingClient, JsonMessageCodec, messagingClient } from "@effex/client";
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
          readonly payload: { id: string };
          readonly key?: string | Uint8Array | null;
          readonly headers?: import("@effex/client").MessageHeaders;
        }
      | {
          readonly destination: "orders.cancelled";
          readonly payload: { reason: string };
          readonly key?: string | Uint8Array | null;
          readonly headers?: import("@effex/client").MessageHeaders;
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
  const first = client.publish({ destination: "orders.created", payload: { id: "1" } });
  const second = client.publish({ destination: "orders.cancelled", payload: { reason: "test" } });
  // @ts-expect-error Unknown destination.
  const unknown = client.publish({ destination: "other", payload: { id: "1" } });
  // @ts-expect-error Payload belongs to a different channel.
  const wrong = client.publish({ destination: "orders.created", payload: { reason: "test" } });
  // @ts-expect-error A union destination cannot be paired with only one channel's payload.
  const ambiguous = client.publish({ destination, payload: { id: "1" } });
  const free = untyped.publish({ destination: "anything", payload: { value: 42 } });
  return [first, second, unknown, wrong, ambiguous, free];
}
void checked;
