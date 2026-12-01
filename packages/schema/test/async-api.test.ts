import type { MessagingAdapter } from "@effex/messaging";
import { JsonMessageCodec } from "@effex/client";
import { Module, UseLayer, UseModule, createToken } from "@effex/core";
import { OnMessage, UseMessaging } from "@effex/messaging";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { getAsyncAPI, Payload } from "../src/events/messaging/index.js";

describe("consumer AsyncAPI", () => {
  it("reads payload declarations and transport channels without acquiring the server", () => {
    let acquisitions = 0;
    const Missing = createToken<string>("late-inspection-dependency");
    const Unrelated = createToken<string>("unrelated-inspection-provider");
    const Orders = createToken<MessagingAdapter>("orders-adapter");
    @OnMessage("created")
    @Payload(Schema.Struct({ name: Schema.String }))
    class Handler {
      handle() {}
    }
    @Module()
    @UseLayer({
      token: Unrelated,
      inject: [Missing],
      useFactory: (value: string) => {
        acquisitions++;
        return value;
      },
    })
    @UseMessaging({
      adapter: {
        token: Orders,
        channels: ["orders"],
        codec: JsonMessageCodec,
        provider: {
          token: Orders,
          inject: [],
          useFactory: () => {
            acquisitions++;
            return {
              client: undefined,
              publish: () => Effect.void,
              consume: () => Effect.succeed(Effect.never),
            };
          },
        },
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

  it("rejects DI-backed configuration without acquiring or invoking it", () => {
    const Input = createToken<string>("asyncapi-input");
    let calls = 0;
    @Module()
    class Configured {
      static configure() {
        return {
          module: Configured,
          inject: [Input],
          factory: (value: string) => {
            calls++;
            return { value };
          },
        };
      }
    }
    @Module()
    @UseLayer({
      token: Input,
      useFactory: () => {
        calls++;
        return "value";
      },
    })
    @UseModule(Configured.configure())
    class Root {}
    expect(() => getAsyncAPI(Root)).toThrow(/Root.*Configured.*zero-dependency factory/);
    expect(calls).toBe(0);
  });
});
