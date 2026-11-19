import { createModuleApplication } from "@effex/app";
import { createToken, Module, UseLayer } from "@effex/core";
import { MessageLifecycle, Middleware, On as Message, OnStage, UseMiddleware } from "@effex/events";
import { Get, HttpRouteLifecycle, Post, UseHttp } from "@effex/http";
import { layer } from "@effex/http-uws";
import { JsonMessageCodec, UseMessaging } from "@effex/messaging";
import { JsonCodec, On, UseWS } from "@effex/ws";
import { Context, Effect, Exit, Layer, Predicate, References, Scope } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import { MiddlewareProbe } from "./middleware-probe.js";
import type { EventContext } from "@effex/events";
import type { HttpEventContext } from "@effex/http";
import type {
  MessageBytes,
  MessagingAdapter,
  MessagingClient,
  MessagingEventContext,
  MessagingRecord,
} from "@effex/messaging";

@Get("/health")
class Health {
  handle() {
    return HttpServerResponse.text("ok");
  }
}

@Post("/payload")
class Echo {
  handle(context: HttpEventContext) {
    return Effect.map(context.request.json, HttpServerResponse.jsonUnsafe);
  }
}

@On((message) => Predicate.isObject(message) && "event" in message && message.event === "ping")
class Ping {
  handle() {
    return { event: "pong", data: 42 };
  }
}

@Message({ eventName: "order" })
class Order {
  count = 0;
  last: unknown;

  handle(context: MessagingEventContext) {
    this.count++;
    this.last = context.message;
  }
}

class MemoryAdapter implements MessagingAdapter {
  dispatch?: (record: MessagingRecord) => Effect.Effect<void, unknown>;
  published: MessageBytes = null;

  publish(message: { readonly value: MessageBytes }) {
    return Effect.sync(() => {
      this.published = message.value;
    });
  }

  consume(dispatch: (record: MessagingRecord) => Effect.Effect<void, unknown>) {
    this.dispatch = dispatch;
    return Effect.succeed(Effect.never);
  }
}

const Adapter = createToken<MessagingAdapter>("benchmark/comparison/adapter");
const Client = createToken<MessagingClient>("benchmark/comparison/client");

export async function createEffexComparison(
  resources: AsyncDisposableStack,
  matchedMiddleware = false,
) {
  const adapter = new MemoryAdapter();
  const probe = new MiddlewareProbe();
  @Middleware()
  class Observer {
    @OnStage(HttpRouteLifecycle, "validate")
    @OnStage(MessageLifecycle, "validate")
    before(context: EventContext<unknown>) {
      return Effect.acquireRelease(
        Effect.sync(() => {
          const invocation = probe.begin(context.metadata);
          context.store.set(MiddlewareProbe.invocation, invocation);
          return invocation;
        }),
        (invocation) => Effect.sync(() => probe.release(invocation)),
      );
    }

    @OnStage(HttpRouteLifecycle, "result")
    @OnStage(MessageLifecycle, "result")
    after(context: EventContext<unknown>) {
      probe.after(context.store.get(MiddlewareProbe.invocation));
    }
  }
  @Module()
  @UseLayer(Adapter, adapter)
  @UseHttp({ handlers: [Health, Echo] })
  @UseWS({ server: { url: "/socket" }, handlers: [Ping], codec: JsonCodec })
  @UseMessaging({ adapter: Adapter, client: Client, handlers: [Order], codec: JsonMessageCodec })
  class Root {}
  if (matchedMiddleware) {
    UseMiddleware(Observer)(Root);
  }

  const scope = await Effect.runPromise(Scope.make());
  resources.defer(() => Effect.runPromise(Scope.close(scope, Exit.void)));
  const server = await Effect.runPromise(
    Layer.buildWithScope(layer({ port: 0, host: "127.0.0.1" }), scope).pipe(
      Effect.map((services) => Context.get(services, HttpServer.HttpServer)),
    ),
  );
  const app = await Effect.runPromise(
    createModuleApplication(Root, { config: { logger: { level: "None" } } }).pipe(
      Effect.provideService(HttpServer.HttpServer, server),
      Effect.provideService(Scope.Scope, scope),
      Effect.provideService(References.MinimumLogLevel, "None"),
    ),
  );
  const dispatch = adapter.dispatch;
  if (!dispatch) {
    throw new Error("Effex comparison consumer did not start");
  }
  const client = app.get(Client);
  const order = app.get(Order);
  return {
    url: HttpServer.formatAddress(server.address),
    publish: (message: unknown) =>
      Effect.runPromise(client.publish({ destination: "orders", payload: message })),
    consume: (value: Uint8Array) => Effect.runPromise(dispatch({ destination: "orders", value })),
    published: () => adapter.published,
    received: () => ({ count: order.count, last: order.last }),
    middleware: () => probe.snapshot(),
  };
}
