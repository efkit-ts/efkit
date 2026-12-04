import { createModuleApplication } from "@efkit/app";
import { JsonMessageCodec } from "@efkit/client";
import { Module, UseModule, createToken } from "@efkit/core";
import { EventBus, EventModule, MessageLifecycle, On } from "@efkit/events";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import type {
  MessagingAdapter,
  MessagingAdapterDefinition,
  MessagingEventContext,
  MessagingRecord,
} from "../src/index.js";
import { OnMessage, UseMessaging } from "../src/index.js";

describe("message handler groups", () => {
  it("routes identical messaging names only through the configured group without rewriting payloads", async () => {
    const deliveries = new Map<string, (record: MessagingRecord) => Effect.Effect<void, unknown>>();
    const seen: [string, string, unknown][] = [];
    const server = (name: string): MessagingAdapterDefinition => {
      const token = createToken<MessagingAdapter>(`adapter:${name}`);
      return {
        token,
        provider: {
          token,
          *use(): Generator<unknown, MessagingAdapter, unknown> {
            return {
              codec: JsonMessageCodec,
              consume: (dispatch) =>
                Effect.sync(() => {
                  deliveries.set(name, dispatch);
                  return Effect.never;
                }),
            };
          },
        },
      };
    };
    @OnMessage("created")
    class First {
      handle(context: MessagingEventContext) {
        seen.push(["first", context.metadata.eventName, context.message]);
      }
    }
    @OnMessage("created")
    class Second {
      handle(context: MessagingEventContext) {
        seen.push(["second", context.metadata.eventName, context.message]);
      }
    }
    @On("legacy")
    class Legacy {
      handle(context: MessagingEventContext) {
        seen.push(["legacy", context.metadata.eventName, context.message]);
      }
    }
    @Module()
    @UseMessaging({ adapter: server("first"), handlers: [First, Legacy] })
    class FirstModule {}
    @Module()
    @UseMessaging({ adapter: server("second"), handlers: [Second] })
    class SecondModule {}
    @Module()
    @UseModule(FirstModule)
    @UseModule(SecondModule)
    class Root {}

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* createModuleApplication(Root);
          for (const name of ["first", "second"]) {
            const dispatch = deliveries.get(name);
            if (!dispatch) {
              throw new Error(`Missing delivery callback for ${name}`);
            }
            for (const eventName of [
              "created",
              "messaging:created",
              ...(name === "first" ? ["legacy"] : []),
            ]) {
              yield* dispatch({
                destination: "same-topic",
                value: new TextEncoder().encode(JSON.stringify({ eventName })),
              });
            }
          }
        }),
      ),
    );
    expect(seen).toEqual([
      ["first", "messaging:created", { eventName: "created" }],
      ["first", "messaging:created", { eventName: "messaging:created" }],
      ["legacy", "legacy", { eventName: "legacy" }],
      ["second", "messaging:created", { eventName: "created" }],
      ["second", "messaging:created", { eventName: "messaging:created" }],
    ]);
  });

  it("preserves pattern capture and priority through the common namespace", async () => {
    @OnMessage("order.{id}", { priority: 10 })
    class Selected {
      handle(context: MessagingEventContext) {
        return context.params?.id;
      }
    }
    @OnMessage("order.*", { priority: 0 })
    class Lower {
      handle() {
        throw new Error("Lower-priority handler must not run");
      }
    }
    @Module()
    @UseModule(
      EventModule.configure(() => ({ handlers: [Selected, Lower], lifecycle: MessageLifecycle })),
    )
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Root);
          const result = yield* app
            .get(EventBus)
            .dispatchMessageContextEffect<MessagingEventContext>(
              "messaging:order.42",
              Object.freeze([Selected, Lower]),
              (store) => ({
                input: { eventName: "order.42" },
                message: { eventName: "order.42" },
                payload: { eventName: "order.42" },
                record: { destination: "orders", value: null },
                store,
                result: undefined,
              }),
              { source: "messaging", module: Root },
            );
          expect(result).toBe("42");
        }),
      ),
    );
  });

  it.each(["", null, undefined])(
    "rejects invalid message names %j before creating a declaration",
    (name) => {
      expect(() => Reflect.apply(OnMessage, undefined, [name])).toThrow(
        "@OnMessage expects a non-empty event name string",
      );
    },
  );
});
