import { CurrentLifecycleContext } from "@efkit/core/runtime";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { JsonMessageCodec, messagingClient } from "../src/index.js";

async function publishWith(
  current: unknown,
  message: { correlationid?: string; causationid?: string } = {},
) {
  const sent: unknown[] = [];
  const client = messagingClient(
    ({ value }) =>
      Effect.sync(() => {
        sent.push(value);
      }),
    JsonMessageCodec,
  );
  const publish = client.publish({ destination: "orders", type: "created", data: {}, ...message });
  await Effect.runPromise(
    Effect.provideService(publish, CurrentLifecycleContext, current as undefined),
  );
  return JSON.parse(String(sent[0]));
}

describe("messagingClient correlation", () => {
  it("continues the chain of the event being handled", async () => {
    const envelope = await publishWith({ event: { id: "evt-2", correlationid: "chain-1" } });
    expect(envelope).toMatchObject({ correlationid: "chain-1", causationid: "evt-2" });
  });

  it("lets a publication set its own correlation", async () => {
    const envelope = await publishWith(
      { event: { id: "evt-2", correlationid: "chain-1" } },
      { correlationid: "other", causationid: "evt-9" },
    );
    expect(envelope).toMatchObject({ correlationid: "other", causationid: "evt-9" });
  });

  it("starts a new chain outside any event", async () => {
    const envelope = await publishWith(undefined);
    expect(envelope).not.toHaveProperty("correlationid");
    expect(envelope).not.toHaveProperty("causationid");
  });
});
