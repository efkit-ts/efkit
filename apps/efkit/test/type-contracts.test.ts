import type { MessagingClient } from "@efkit/client";
import { fetchClient } from "@efkit/client-fetch";
import { createApi } from "@efkit/utils";
import { expectTypeOf, it } from "vitest";
import type { Channels } from "./fixtures/generated/channels.js";
import type { Paths } from "./fixtures/generated/paths.js";

it("accepts generated paths and channel maps", () => {
  expectTypeOf(createApi<Paths>()).toBeObject();
  expectTypeOf(fetchClient()).toBeObject();
});

function check(client: MessagingClient<Channels>) {
  const created = client.publish({
    destination: "orders.created",
    type: "created",
    data: { id: "1" },
  });
  const cancelled = client.publish({
    destination: "orders.cancelled",
    type: "cancelled",
    data: { reason: "test" },
  });
  const wrong = client.publish({
    destination: "orders.created",
    type: "created",
    // @ts-expect-error The data belongs to another destination.
    data: { reason: "test" },
  });
  // @ts-expect-error The destination is absent from the schema.
  const missing = client.publish({ destination: "orders.unknown", type: "unknown", data: {} });
  return [created, cancelled, wrong, missing];
}
void check;
