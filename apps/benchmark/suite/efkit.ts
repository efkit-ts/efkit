import type { ModuleContext } from "@efkit/core";
import type { EventContext, HandlerClass } from "@efkit/events";
import type { HttpEventContext } from "@efkit/http";
import type { MessagingAdapter, MessagingEventContext, MessagingRecord } from "@efkit/messaging";
import type { WsCodec, WsEventContext } from "@efkit/messaging-ws";
import type { GrpcEventContext } from "@efkit/rpc-grpc";
import type { Context } from "effect";
import { createApplication } from "@efkit/app";
import { Module, UseLayer } from "@efkit/core";
import { CurrentLifecycleContext } from "@efkit/core/runtime";
import { EventBus, MessageLifecycle, Middleware, OnStage, UseEvents } from "@efkit/events";
import { Post, HttpRequestLifecycle as RouteLifecycle, UseHttp } from "@efkit/http";
import { layer as uws } from "@efkit/http-uws";
import { UseMessaging } from "@efkit/messaging";
import { JsonCodec, On, UseWS } from "@efkit/messaging-ws";
import { RpcLifecycle, UseRpc } from "@efkit/rpc";
import { Unary as OnRpc, defineMessage, grpcServer } from "@efkit/rpc-grpc";
import { Response, Payload as RpcPayload } from "@efkit/schema/grpc";
import { Payload } from "@efkit/schema/http";
import { ServerCredentials } from "@grpc/grpc-js";
import { ByteSize, Effect, Layer, Logger, Option, Schema } from "effect";
import {
  HttpIncomingMessage,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import assert from "node:assert/strict";
import type { Application, Cell, Input, RecordBytes, Work } from "./workload.js";
import { eventBatches } from "./event-batch.js";
import { runEfkit } from "./run-efkit.js";
import { workload } from "./workload.js";

type Frame = { event: string; data: Input };
const parseFrame = (frame: string | Uint8Array): Frame =>
  JSON.parse(typeof frame === "string" ? frame : new TextDecoder().decode(frame)) as Frame;
/**
 * The wire stays `{ event, data }` in every framework; Efkit's boundary reads a CloudEvents
 * envelope, so its codec presents each frame as the envelope `<prefix>.<namespace>.<event>`.
 */
let envelopes = 0;
const toEnvelope = (namespace: "ws" | "messaging", frame: Frame) => ({
  specversion: "1.0",
  // A producer gives each event its own id, and the context audit tells operations apart by it.
  id: `benchmark-${envelopes++}`,
  source: "benchmark",
  type: `com.efkit.${namespace}.${frame.event}`,
  time: "2026-01-01T00:00:00.000Z",
  data: frame.data,
});
const adapterToken = Symbol("mock-adapter");
const input = defineMessage({ name: "Input", fields: { value: { number: 1, type: "string" } } });
const output = defineMessage({ name: "Output", fields: { value: { number: 1, type: "string" } } });
const lifecycles = {
  HTTP: RouteLifecycle,
  WebSocket: MessageLifecycle,
  gRPC: RpcLifecycle,
  Messaging: MessageLifecycle,
} as const;

function middleware(cell: Cell, work: Work) {
  return work.hooks.map(({ stage, name }) => {
    const lifecycle = lifecycles[cell.transport];

    @Middleware()
    class Hook {
      @OnStage(lifecycle, stage)
      run() {
        work.hit(name);
      }
    }

    return Hook;
  });
}

function verifyOperation<A>(work: Work, context: EventContext<unknown>, result: A) {
  const audit = work.contextAudit;
  return Effect.gen(function* () {
    const active = yield* CurrentLifecycleContext;
    assert.equal(active, context, "Efkit handler has no active operation scope");
    const id = context.event.id;
    yield* Effect.addFinalizer(() => Effect.sync(() => audit.release(id)));
    const parent = context.parent;
    yield* Effect.promise(() =>
      audit.arrive(
        id,
        context.store,
        parent && {
          id: context.event.causationid ?? "",
          store: parent.store,
        },
      ),
    );
    assert.equal(
      yield* CurrentLifecycleContext,
      active,
      "Efkit lost operation context after await",
    );
    return result;
  });
}

function http(work: Work, cell: Cell) {
  @Post(workload.path)
  class Route {
    handle(context: HttpEventContext<{ body?: unknown }>) {
      const response = HttpServerResponse.jsonUnsafe(work.handle(context.payload?.body));
      return work.contextAudit.active
        ? Effect.gen(function* () {
            const query = yield* HttpServerRequest.ParsedSearchParams;
            assert.equal(query.trial, workload.query.trial);
            return yield* verifyOperation(work, context, response);
          })
        : response;
    }
  }
  if (cell.profile !== "Bare") {
    Payload({ body: Schema.Unknown })(Route);
  }
  return UseHttp({ handlers: [Route], responseValidation: false });
}

const wsCodec: WsCodec = {
  decode: (frame) => toEnvelope("ws", parseFrame(frame)),
  // The reply is an envelope around the handler's result; the benchmark's wire reply is the result.
  encode: (message) => JsonCodec.encode((message as { data: unknown }).data),
};

function ws(work: Work, direct: HandlerClass[]) {
  @On(workload.event)
  class FrameHandler {
    handle(context: WsEventContext<Input>) {
      const response = work.handle(context.message);
      return work.contextAudit.active ? verifyOperation(work, context, response) : response;
    }
  }
  // The wire frame stays `{ event, data }`; the codec presents it as the CloudEvents envelope
  // the boundary reads, without changing the published workload.
  direct.push(FrameHandler);
  return UseWS({ server: { url: workload.path }, codec: wsCodec, handlers: [FrameHandler] });
}

function grpc(work: Work, server: ReturnType<typeof grpcServer>) {
  @OnRpc({ service: "benchmark.Dispatch", rpc: "Invoke" })
  @RpcPayload(input)
  @Response(output)
  class Invoke {
    handle(context: GrpcEventContext<typeof input>) {
      const response = work.handle(context.payload.data);
      return work.contextAudit.active ? verifyOperation(work, context, response) : response;
    }
  }
  return UseRpc({ adapter: server, handlers: [Invoke] });
}

function messaging(
  work: Work,
  adapter: MessagingAdapter,
  handlers?: readonly HandlerClass[],
  direct: HandlerClass[] = [],
) {
  @On(workload.event)
  class Delivery {
    handle(context: MessagingEventContext<Input>) {
      work.handle(context.message);
      return work.contextAudit.active ? verifyOperation(work, context, undefined) : undefined;
    }
  }
  direct.push(...(handlers ?? [Delivery]));
  return [
    UseLayer(adapterToken, adapter),
    UseMessaging({
      adapter: adapterToken,
      handlers: handlers ?? [Delivery],
      codec: {
        encode: (message: unknown) => JSON.stringify(message),
        decode: (bytes) => {
          assert(bytes !== null, "Mock deliveries must carry JSON bytes");
          return toEnvelope("messaging", workload.decode(bytes as Uint8Array));
        },
      },
    }),
  ];
}

/**
 * Event-count fixtures: N declared events in one mix behind the
 * same audited handler shape as the published workload. HTTP mixes literal
 * and parameterized router paths (router-side matching); ws/messaging mix
 * literal events and trie patterns; gRPC generates an N-method proto.
 */
function batchHandlers(cell: Cell, work: Work): readonly HandlerClass[] {
  const batch = cell.events!;
  const { name } = eventBatches.names(batch, cell.transport);
  const audit = work.contextAudit;
  return Array.from({ length: batch.count }, (_, index) => {
    switch (cell.transport) {
      case "HTTP": {
        class Route {
          handle(context: HttpEventContext<{ body?: unknown }>) {
            const response = HttpServerResponse.jsonUnsafe(work.handle(context.payload?.body));
            return audit.active ? verifyOperation(work, context, response) : response;
          }
        }
        Post(name(index) as HttpRouter.PathInput)(Route);
        return Route;
      }
      case "gRPC": {
        class Call {
          handle(context: GrpcEventContext<typeof input>) {
            const response = work.handle(context.payload.data);
            return audit.active ? verifyOperation(work, context, response) : response;
          }
        }
        OnRpc({ service: "benchmark.Dispatch", rpc: `M${index}` })(Call);
        RpcPayload(input)(Call);
        Response(output)(Call);
        return Call;
      }
      case "WebSocket": {
        class Message {
          handle(context: WsEventContext<Input>) {
            const response = work.handle(context.message);
            return audit.active ? verifyOperation(work, context, response) : response;
          }
        }
        On(name(index))(Message);
        return Message;
      }
      default: {
        class Delivery {
          handle(context: MessagingEventContext<Input>) {
            work.handle(context.message);
            return audit.active ? verifyOperation(work, context, undefined) : undefined;
          }
        }
        On(name(index))(Delivery);
        return Delivery;
      }
    }
  });
}

export async function startEfkit(
  cell: Cell,
  work: Work,
  rpcPort?: number,
): Promise<Application & { readonly invoke: (data: string | Uint8Array) => Promise<unknown> }> {
  let dispatch: ((record: MessagingRecord) => Effect.Effect<void, unknown>) | undefined;
  const directHandlers: HandlerClass[] = [];
  const server = grpcServer({
    address: `${workload.host}:${rpcPort}`,
    credentials: ServerCredentials.createInsecure(),
  });
  const adapter: MessagingAdapter = {
    consume: (receive) =>
      Effect.sync(() => {
        dispatch = receive;
        return Effect.never;
      }),
  };
  const network = cell.transport === "HTTP" || cell.transport === "WebSocket";
  const ready = Promise.withResolvers<{
    bus: EventBus;
    port: number;
    context: Context.Context<never>;
  }>();
  let bus: EventBus;
  let port = rpcPort as number;
  @Module()
  class Root {
    onStartupReady(module: ModuleContext) {
      bus = module.get(EventBus);
      return Effect.gen(function* () {
        if (network) {
          const { address } = Option.getOrThrow(yield* Effect.serviceOption(HttpServer.HttpServer));
          assert(address._tag !== "UnixPathAddress");
          port = address.port;
        }
      });
    }

    onApplicationExecute(module: ModuleContext) {
      return Effect.gen(function* () {
        work.bind((token) => module.get(token));
        const context = yield* Effect.context<never>();
        ready.resolve({ bus, port, context });
        return yield* Effect.never;
      });
    }
  }
  if (cell.events) {
    const handlers = batchHandlers(cell, work);
    switch (cell.transport) {
      case "HTTP":
        UseHttp({ handlers })(Root);
        break;
      case "WebSocket":
        directHandlers.push(...handlers);
        UseWS({ server: { url: workload.path }, codec: wsCodec, handlers })(Root);
        break;
      case "gRPC":
        UseRpc({ adapter: server, handlers })(Root);
        break;
      case "Messaging":
        for (const apply of messaging(work, adapter, handlers, directHandlers)) {
          apply(Root);
        }
        break;
    }
  } else {
    switch (cell.transport) {
      case "HTTP":
        http(work, cell)(Root);
        break;
      case "WebSocket":
        ws(work, directHandlers)(Root);
        break;
      case "gRPC":
        grpc(work, server)(Root);
        break;
      case "Messaging":
        for (const apply of messaging(work, adapter, undefined, directHandlers)) {
          apply(Root);
        }
        break;
    }
  }
  UseEvents({ middleware: middleware(cell, work) })(Root);
  for (const { token, value } of work.providers) {
    UseLayer(token, value)(Root);
  }

  const platform = network ? uws({ host: workload.host, port: 0 }) : Layer.empty;
  const { value, close } = await runEfkit(
    createApplication(Root).pipe(
      Effect.provide(Layer.merge(Logger.layer([]), platform)),
      Effect.provideService(HttpRouter.RouterConfig, {
        caseSensitive: true,
        ignoreTrailingSlash: false,
      }),
      Effect.provideService(
        HttpIncomingMessage.MaxBodySize,
        ByteSize.bytes(workload.httpBodyLimit),
      ),
    ),
    ready.promise,
  );
  try {
    const { bus, port, context } = value;
    // Direct invocation (experiment only): the fixture's handler classes,
    // pre-bound through the bus's prepared dispatch, callable straight from a
    // transport callback — the `uwsApp.invokeHandler(path, data)` shape with
    // no loopback fetch. Literal selection is one keyed map hit per frame.
    // The owner context is snapshotted once to avoid per-call rebuilding.
    const dispatchDirect = bus.prepareMessageDispatch(directHandlers, {
      source: cell.transport === "Messaging" ? "messaging" : "ws",
      module: Root,
    });
    const invoke = (data: string | Uint8Array): Promise<unknown> => {
      const frame = parseFrame(data);
      assert(typeof frame.event === "string", "Direct invocation requires a named event");
      return Effect.runPromise(
        Effect.provideContext(
          dispatchDirect(frame.event, (store) => ({
            input: frame.data,
            message: frame.data,
            payload: frame.data,
            store,
            result: undefined,
          })),
          context,
        ),
      );
    };
    if (cell.transport !== "Messaging") {
      assert(port);
      return { port, close, invoke };
    }
    const receive = dispatch;
    assert(receive, "Mock consumer was not installed");
    return {
      close,
      deliver: (record: RecordBytes) => Effect.runPromise(receive(record)),
      invoke,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
