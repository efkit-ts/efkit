import type { MessagingAdapter } from "@efkit/messaging";
import { JsonMessageCodec } from "@efkit/client";
import { Module, serviceKey, UseLayer, UseModule, createToken } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { OnMessage, UseMessaging } from "@efkit/messaging";
import { asyncApiGenerator } from "@efkit/schema/generators/documents";
import { Payload } from "@efkit/schema/messaging";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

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
      *use() {
        const value: string = yield* serviceKey(Missing);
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
          *use() {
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
          options: function* () {
            const value: string = yield* serviceKey(Input);
            calls++;
            return { value };
          },
        };
      }
    }
    @Module()
    @UseLayer({
      token: Input,
      *use() {
        calls++;
        return "value";
      },
    })
    @UseModule(Configured.configure())
    class Root {}
    expect(() => inspectModuleGraph(Root, metadata.fork())).toThrow(
      "Root failed resolving Symbol(asyncapi-input) for Configured configuration; inspection requires a value or a generator that yields nothing",
    );
    expect(calls).toBe(0);
  });
});
