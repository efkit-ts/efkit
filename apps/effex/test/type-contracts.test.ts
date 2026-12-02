import type { MessagingClient } from "@effex/client";
import { fetchApi } from "@effex/client-fetch";
import { expectTypeOf, it } from "vitest";
import type { Channels } from "./fixtures/generated/channels.js";
import type { Paths } from "./fixtures/generated/paths.js";

it("accepts generated paths and channel maps", () => {
  expectTypeOf(fetchApi<Paths>()).toBeObject();
});

function check(client: MessagingClient<Channels>) {
  const created = client.publish({ destination: "orders.created", payload: { id: "1" } });
  const cancelled = client.publish({
    destination: "orders.cancelled",
    payload: { reason: "test" },
  });
  // @ts-expect-error The payload belongs to another destination.
  const wrong = client.publish({ destination: "orders.created", payload: { reason: "test" } });
  // @ts-expect-error The destination is absent from the schema.
  const missing = client.publish({ destination: "orders.unknown", payload: {} });
  return [created, cancelled, wrong, missing];
}
void check;
