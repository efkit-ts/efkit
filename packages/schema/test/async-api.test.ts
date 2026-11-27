import { Module } from "@effex/core";
import { JsonMessageCodec, OnMessage, UseMessaging } from "@effex/messaging";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { getAsyncAPI, Payload } from "../src/events/messaging/index.js";

describe("consumer AsyncAPI", () => {
  it("reads payload declarations and transport channels without acquiring the server", () => {
    let acquisitions = 0;
    @OnMessage("created")
    @Payload(Schema.Struct({ name: Schema.String }))
    class Handler {
      handle() {}
    }
    @Module()
    @UseMessaging({
      server: {
        channels: ["orders"],
        codec: JsonMessageCodec,
        acquire: () =>
          Effect.sync(() => {
            acquisitions++;
            return { consume: () => Effect.succeed(Effect.never) };
          }),
      },
      handlers: [Handler],
    })
    class Root {}
    const document = getAsyncAPI(Root);
    expect(document.asyncapi).toBe("3.0.0");
    expect(document.channels["Root.orders"]).toMatchObject({
      address: "orders",
      messages: { "messaging:created": { payload: { properties: { name: { type: "string" } } } } },
    });
    expect(document.operations["Root.orders.Handler"]).toMatchObject({ action: "receive" });
    expect(acquisitions).toBe(0);
  });
});
