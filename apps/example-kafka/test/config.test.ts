import type { MessagingModuleOptions } from "@effex/messaging";
import { createModuleRuntime } from "@effex/core";
import { metadata } from "@effex/core/extension";
import { inspectModuleGraph } from "@effex/core/runtime";
import { EventModule, eventName } from "@effex/events";
import { MessagingModule, messagingDeclarations } from "@effex/messaging";
import { ConfigProvider, Effect } from "effect";
import { Kafka } from "kafkajs";
import { describe, expect, it } from "vitest";
import { createAppModule } from "../src/app.js";
import { kafka } from "../src/config/kafka.js";
import { PublisherService } from "../src/modules/orders/infrastructure/services/publisher.service.js";
import { OrderCreatedHandler } from "../src/modules/orders/presentation/handlers/order-created.handlers.js";

const defaults = { brokers: ["127.0.0.1:9092"], group: "effex-example", directInstance: false };

const read = (env: Record<string, unknown>) =>
  kafka.parse(ConfigProvider.fromUnknown(env, { preserveEmptyStrings: true }));

describe("Kafka connection settings", () => {
  it("defaults to the loopback broker and the example group", async () => {
    await expect(Effect.runPromise(read({}))).resolves.toEqual(defaults);
  });

  it("reads the broker list and the consumer group", async () => {
    await expect(
      Effect.runPromise(read({ KAFKA_BROKERS: "a:9092,b:9092", KAFKA_GROUP: "billing" })),
    ).resolves.toEqual({
      ...defaults,
      brokers: ["a:9092", "b:9092"],
      group: "billing",
    });
  });

  it.each([
    ["1", true],
    ["true", false],
    ["0", false],
    ["", false],
  ])(
    "selects the direct instance branch only for KAFKA_DIRECT_INSTANCE=%j",
    async (value, directInstance) => {
      const settings = Effect.runPromise(read({ KAFKA_DIRECT_INSTANCE: value }));
      await expect(settings).resolves.toMatchObject({ directInstance });
    },
  );

  it.each(["", "a:9092,", "a:9092,,b:9092", ",", ",a:9092"])(
    "rejects an empty broker entry in KAFKA_BROKERS=%j before composing the root",
    async (KAFKA_BROKERS) => {
      let composed: unknown;
      const program = Effect.flatMap(read({ KAFKA_BROKERS }), (settings) =>
        Effect.sync(() => {
          composed = createAppModule(settings);
        }),
      );
      await expect(Effect.runPromise(program)).rejects.toThrow(/KAFKA_BROKERS/);
      expect(composed).toBeUndefined();
    },
  );

  it.each([false, true])(
    "shares one adapter token between consuming and publishing (direct instance: %s)",
    (directInstance) => {
      const root = createAppModule({ ...defaults, directInstance });
      const reader = metadata.fork();
      const graph = inspectModuleGraph(root, reader, [], { deferInjected: true });
      const orders = graph.modules.find((module) => module.name === "OrdersModule");
      const messaging = graph.uses.find(
        (use) => use.owner === orders && use.module === MessagingModule,
      );
      const token = (messaging?.options as MessagingModuleOptions | undefined)?.adapter;
      const event = EventModule.getEvent(OrderCreatedHandler, reader);

      expect(graph.uses.filter((use) => use.owner === root).map((use) => use.module)).toEqual([
        orders,
      ]);
      expect(orders && reader.get(messagingDeclarations, orders)).toEqual([
        { handlers: [OrderCreatedHandler], channels: ["effex-orders"] },
      ]);
      expect(event && eventName(event)).toBe("messaging:created");

      // Publishing selects the token as a provider dependency, which the graph does not list.
      const { providers } = createModuleRuntime().composer.compose(root, reader);
      const adapter = providers.filter((plan) => plan.provider.token === token);
      const publisher = providers.find((plan) => plan.provider.token === PublisherService);
      const messages = providers.find((plan) => plan.provider.token === publisher?.dependencies[0]);
      expect(adapter).toHaveLength(1);
      expect(messages?.dependencies).toEqual([token]);
      if (directInstance) {
        expect(adapter[0]?.dependencies).toEqual([]);
        return;
      }
      const shared = providers.find((plan) => plan.provider.token === adapter[0]?.dependencies[0]);
      expect(adapter[0]?.dependencies).toHaveLength(1);
      expect(shared?.provider).toMatchObject({ useValue: expect.any(Kafka) });
    },
  );
});
