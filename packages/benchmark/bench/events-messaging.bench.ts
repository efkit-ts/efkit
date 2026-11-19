import { bootstrap } from "@effex/app/host";
import { createToken, Module, UseLayer, UseModule } from "@effex/core";
import { EventBus, EventModule, Middleware, On, OnStage, UseMiddleware } from "@effex/events";
import { JsonMessageCodec, UseMessaging } from "@effex/messaging";
import { Effect } from "effect";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { ApplicationHost } from "@effex/app/host";
import type { EventContext, EventLifecycle } from "@effex/events";
import type { MessagingAdapter, MessagingClient, MessagingRecord } from "@effex/messaging";

const options = { time: 250, warmupTime: 100, iterations: 10, warmupIterations: 5 };
const Lifecycle = { before: ["before"], after: ["after"] } as const satisfies EventLifecycle;
class PlainEvent {
  readonly value = 42;
}
class MiddlewareEvent {
  readonly value = 42;
}

@On(PlainEvent)
class PlainHandler {
  handle(context: EventContext<PlainEvent>) {
    return context.input.value;
  }
}

@Middleware()
class Observer {
  @OnStage(Lifecycle, "before")
  before() {
    // Intentionally no-op to measure middleware invocation overhead.
  }

  @OnStage(Lifecycle, "after")
  after() {
    // Intentionally no-op to measure middleware invocation overhead.
  }
}

@On(MiddlewareEvent)
@UseMiddleware(Observer)
class MiddlewareHandler {
  handle(context: EventContext<MiddlewareEvent>) {
    return context.input.value;
  }
}

@On({ eventName: "order" })
class MessageHandler {
  handle() {
    received++;
  }
}

let received = 0;
class MemoryAdapter implements MessagingAdapter {
  dispatch?: (record: MessagingRecord) => Effect.Effect<void, unknown>;

  publish() {
    return Effect.void;
  }

  consume(dispatch: (record: MessagingRecord) => Effect.Effect<void, unknown>) {
    this.dispatch = dispatch;
    return Effect.succeed(Effect.never);
  }
}

const adapter = new MemoryAdapter();
const Adapter = createToken<MessagingAdapter>("benchmark/adapter");
const Client = createToken<MessagingClient>("benchmark/client");
@Module()
@UseLayer(Adapter, adapter)
@UseModule(EventModule, {
  handlers: [PlainHandler, MiddlewareHandler],
  lifecycle: Lifecycle,
})
@UseMessaging({
  adapter: Adapter,
  client: Client,
  handlers: [MessageHandler],
  codec: JsonMessageCodec,
})
class Root {}

const message = { eventName: "order", id: 42 };
const codec = JsonMessageCodec;
const record = { destination: "orders", value: new TextEncoder().encode(JSON.stringify(message)) };
let app: ApplicationHost;
let bus: EventBus;
let client: MessagingClient;
let dispatch: (record: MessagingRecord) => Effect.Effect<void, unknown>;
beforeAll(async () => {
  app = await bootstrap(Root, { config: { logger: { level: "None" } } });
  bus = app.get(EventBus);
  client = app.get(Client);
  if (!adapter.dispatch) {
    throw new Error("Messaging consumer did not start");
  }
  dispatch = adapter.dispatch;
  expect(await bus.dispatch(new PlainEvent())).toBe(42);
  expect(await bus.dispatch(new MiddlewareEvent())).toBe(42);
  await Effect.runPromise(dispatch(record));
  expect(received).toBe(1);
});
afterAll(async () => {
  await app?.shutdown();
});

it("event dispatch and middleware", async ({ bench }) => {
  const plain = new PlainEvent();
  const withMiddleware = new MiddlewareEvent();
  await bench("dispatch without middleware", () => bus.dispatch(plain)).run(options);
  await bench("dispatch with before and after middleware", () => bus.dispatch(withMiddleware)).run(
    options,
  );
}, 120_000);

it("event and middleware registration", async ({ bench }) => {
  await bench("startup and shutdown with event and messaging registrations", async () => {
    const instance = await bootstrap(Root, { config: { logger: { level: "None" } } });
    await instance.shutdown();
  }).run(options);
}, 120_000);

it("registered message routing / literal text / last handler", async ({ bench }) => {
  for (const size of [1, 32, 256]) {
    const handlers = Object.freeze(
      Array.from({ length: size }, (_, index) => {
        @On(`message-${index}`)
        class Handler {
          handle() {
            return index;
          }
        }
        return Handler;
      }),
    );
    @Module()
    @UseModule(EventModule, { handlers })
    class Group {}
    const host = await bootstrap(Group, { config: { logger: { level: "None" } } });
    try {
      const dispatcher = host.get(EventBus);
      const input = `message-${size - 1}`;
      const run = () =>
        Effect.runPromise(
          dispatcher.dispatchMessageContextEffect(input, handlers, (store) => ({
            input,
            store,
            result: undefined,
          })),
        );
      expect(await run()).toBe(size - 1);
      await bench(`dispatch / ${size} registered text handlers`, run).run(options);
    } finally {
      await host.shutdown();
    }
  }
}, 120_000);

it("messaging", async ({ bench }) => {
  await bench("JSON encode", () => codec.encode(message)).run(options);
  await bench("JSON decode bytes", () => codec.decode(record.value)).run(options);
  await bench("publish via in-memory adapter", () =>
    Effect.runPromise(client.publish({ destination: "orders", payload: message }))).run(options);
  await bench("consume and dispatch via in-memory adapter", () =>
    Effect.runPromise(dispatch(record))).run(options);
}, 120_000);
