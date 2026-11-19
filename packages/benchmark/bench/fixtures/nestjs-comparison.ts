import { Body, Controller, Get, Header, HttpCode, Module, Post } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { BaseRpcContext, ClientProxy, EventPattern, Payload, Server } from "@nestjs/microservices";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { ExpressAdapter } from "@nestjs/platform-express";
import { WsAdapter } from "@nestjs/platform-ws";
import { SubscribeMessage, WebSocketGateway } from "@nestjs/websockets";
import { defer, finalize, lastValueFrom, tap } from "rxjs";
import { MiddlewareProbe } from "./middleware-probe.js";
import type { MiddlewareInvocation } from "./middleware-probe.js";
import type { CallHandler, ExecutionContext, NestInterceptor } from "@nestjs/common";
import type { Observable } from "rxjs";
import type { ReadPacket } from "@nestjs/microservices";

class Routes {
  count = 0;
  last: unknown;

  health() {
    return "ok";
  }

  echo(body: unknown) {
    return body;
  }

  order(message: unknown) {
    this.count++;
    this.last = message;
  }
}

// Apply Nest's decorator factories explicitly: no legacy TypeScript decorator transform.
Controller()(Routes);
Get("/health")(
  Routes.prototype,
  "health",
  Object.getOwnPropertyDescriptor(Routes.prototype, "health")!,
);
Header("content-type", "text/plain; charset=utf-8")(
  Routes.prototype,
  "health",
  Object.getOwnPropertyDescriptor(Routes.prototype, "health")!,
);
Post("/payload")(
  Routes.prototype,
  "echo",
  Object.getOwnPropertyDescriptor(Routes.prototype, "echo")!,
);
HttpCode(200)(Routes.prototype, "echo", Object.getOwnPropertyDescriptor(Routes.prototype, "echo")!);
Body()(Routes.prototype, "echo", 0);
EventPattern("order")(
  Routes.prototype,
  "order",
  Object.getOwnPropertyDescriptor(Routes.prototype, "order")!,
);
Payload()(Routes.prototype, "order", 0);

class Gateway {
  ping() {
    return { event: "pong", data: 42 };
  }
}
WebSocketGateway({ path: "/socket" })(Gateway);
SubscribeMessage("ping")(
  Gateway.prototype,
  "ping",
  Object.getOwnPropertyDescriptor(Gateway.prototype, "ping")!,
);

class CompletionContext extends BaseRpcContext<[Uint8Array]> {
  constructor(
    value: Uint8Array,
    readonly complete: () => void,
  ) {
    super([value]);
  }
}

class MemoryServer extends Server {
  private readonly decoder = new TextDecoder("utf-8", { fatal: true });

  constructor(private readonly waitForCompletion: boolean) {
    super();
    if (waitForCompletion) {
      this.setOnProcessingEndHook((_transport, context) => {
        if (!(context instanceof CompletionContext)) {
          throw new TypeError("Missing NestJS comparison completion context");
        }
        context.complete();
      });
    }
  }

  listen(ready: () => void) {
    ready();
  }

  close() {}

  on(): never {
    throw new Error("The benchmark memory server has no transport events");
  }

  unwrap(): never {
    throw new Error("The benchmark memory server has no underlying broker");
  }

  async consume(value: Uint8Array): Promise<void> {
    const handler = this.getHandlerByPattern("order");
    if (!handler) {
      throw new Error("NestJS comparison consumer did not start");
    }
    const data: unknown = JSON.parse(this.decoder.decode(value));
    const completion = this.waitForCompletion ? Promise.withResolvers<void>() : undefined;
    await this.handleEvent(
      "order",
      { pattern: "order", data },
      completion
        ? new CompletionContext(value, () => completion.resolve())
        : new BaseRpcContext([value]),
      handler,
    );
    if (completion) {
      await completion.promise;
    }
  }
}

class MemoryClient extends ClientProxy {
  published: string | null = null;

  connect() {
    return Promise.resolve();
  }

  close() {}

  unwrap(): never {
    throw new Error("The benchmark memory client has no underlying broker");
  }

  protected publish(): never {
    throw new Error("The benchmark memory client supports publication, not request/reply");
  }

  protected dispatchEvent<T>(packet: ReadPacket<T>): Promise<T> {
    const encoded = JSON.stringify(packet.data);
    if (encoded === undefined) {
      throw new TypeError("Message is not JSON serializable");
    }
    this.published = encoded;
    return Promise.resolve(packet.data);
  }
}

class Root {}
Module({ controllers: [Routes], providers: [Gateway] })(Root);

class ComparisonInterceptor implements NestInterceptor<unknown, unknown> {
  constructor(private readonly probe: MiddlewareProbe) {}

  intercept(context: ExecutionContext, next: CallHandler<unknown>): Observable<unknown> {
    return defer(() => {
      const store = new Map<unknown, MiddlewareInvocation>();
      const invocation = this.probe.begin(
        Object.freeze({
          invocationId: globalThis.crypto.randomUUID(),
          correlationId: undefined,
          causationId: undefined,
          timestamp: Date.now(),
          source: context.getType(),
          eventName: context.getHandler().name,
          module: Root,
        }),
      );
      store.set(MiddlewareProbe.invocation, invocation);
      return next.handle().pipe(
        tap(() => this.probe.after(store.get(MiddlewareProbe.invocation))),
        finalize(() => this.probe.release(invocation)),
      );
    });
  }
}

export async function createNestComparison(
  resources: AsyncDisposableStack,
  matchedMiddleware = false,
  adapter: "fastify" | "express" = "fastify",
) {
  const http = adapter === "express" ? new ExpressAdapter() : new FastifyAdapter({ logger: false });
  if (http instanceof ExpressAdapter) {
    http.disable("etag");
    http.disable("x-powered-by");
  }
  const app = await NestFactory.create(Root, http, { logger: false, abortOnError: false });
  resources.defer(() => app.close());
  const probe = new MiddlewareProbe();
  if (matchedMiddleware) {
    app.useGlobalInterceptors(new ComparisonInterceptor(probe));
  }
  app.useWebSocketAdapter(new WsAdapter(app));
  const server = new MemoryServer(matchedMiddleware);
  const client = new MemoryClient();
  app.connectMicroservice({ strategy: server }, { inheritAppConfig: matchedMiddleware });
  await app.startAllMicroservices();
  await app.listen(0, "127.0.0.1");
  const routes = app.get(Routes);
  return {
    url: await app.getUrl(),
    publish: async (message: unknown) => {
      await lastValueFrom(client.emit<unknown, unknown>("order", message));
    },
    consume: (value: Uint8Array) => server.consume(value),
    published: () => client.published,
    received: () => ({ count: routes.count, last: routes.last }),
    middleware: () => probe.snapshot(),
  };
}
