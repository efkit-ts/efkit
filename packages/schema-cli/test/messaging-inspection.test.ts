import type { MessagingAdapter } from "@effex/messaging";
import { JsonMessageCodec } from "@effex/client";
import { Module, UseLayer, UseModule, createToken } from "@effex/core";
import { metadata } from "@effex/core/extension";
import { inspectModuleGraph } from "@effex/core/runtime";
import { OnMessage, UseMessaging } from "@effex/messaging";
import { Payload } from "@effex/schema/messaging";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { asyncApiGenerator } from "../src/generators/async-api.js";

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
    const graph = inspectModuleGraph(Root, metadata.fork());
    const file = asyncApiGenerator.generate(graph, undefined)[0];
    expect(file).toMatchObject({
      kind: "document",
      document: {
        asyncapi: "3.0.0",
        channels: {
          "Root.orders": {
            address: "orders",
            messages: {
              "messaging:created": { payload: { properties: { name: { type: "string" } } } },
            },
          },
        },
        operations: { "Root.orders.Handler": { action: "receive" } },
      },
    });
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
    expect(() => inspectModuleGraph(Root, metadata.fork())).toThrow(
      /Root.*Configured.*zero-dependency factory/,
    );
    expect(calls).toBe(0);
  });
});
