import type { HttpUse, RegisteredHttpRoute } from "@efkit/http";
import type { SocketIoOptions } from "@efkit/messaging-socketio";
import { createModuleRuntime } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { EventModule, eventName } from "@efkit/events";
import { HttpModule, registeredRoutes } from "@efkit/http";
import { MessagingModule, messagingDeclarations } from "@efkit/messaging";
import { SocketIoAdapter } from "@efkit/messaging-socketio";
import { rpcDeclarations } from "@efkit/rpc";
import { ConfigProvider, Effect } from "effect";
import { Server } from "socket.io";
import { describe, expect, it } from "vitest";
import { createAppModule } from "../src/app.js";
import { protocols } from "../src/config/protocols.js";
import { JsonRpcHelloHandler } from "../src/modules/greeter/presentation/handlers/jsonrpc-hello.handlers.js";
import { SocketHelloHandler } from "../src/modules/greeter/presentation/handlers/socket-hello.handlers.js";
import { TrpcHelloHandler } from "../src/modules/greeter/presentation/handlers/trpc-hello.handlers.js";

const defaults = { socketIoPort: 3003, trpcPort: 3001 };

const read = (env: Record<string, unknown>) =>
  Effect.runPromise(
    protocols.parse(ConfigProvider.fromUnknown(env, { preserveEmptyStrings: true })),
  );

describe("tRPC, JSON-RPC and Socket.IO settings", () => {
  it("defaults to the Socket.IO and tRPC ports", async () => {
    await expect(read({})).resolves.toEqual(defaults);
  });

  it("reads both ports, including an ephemeral port 0", async () => {
    await expect(read({ SOCKETIO_PORT: "4003", TRPC_PORT: "4001" })).resolves.toEqual({
      socketIoPort: 4003,
      trpcPort: 4001,
    });
    await expect(read({ SOCKETIO_PORT: "0", TRPC_PORT: "0" })).resolves.toEqual({
      socketIoPort: 0,
      trpcPort: 0,
    });
    await expect(read({ SOCKETIO_PORT: "65535", TRPC_PORT: "65535" })).resolves.toEqual({
      socketIoPort: 65535,
      trpcPort: 65535,
    });
  });

  it.each([
    ["SOCKETIO_PORT", ""],
    ["SOCKETIO_PORT", "abc"],
    ["SOCKETIO_PORT", "-1"],
    ["TRPC_PORT", "70000"],
    ["TRPC_PORT", "3001.5"],
  ])("rejects a malformed %s=%j", async (name, value) => {
    await expect(read({ [name]: value })).rejects.toThrow(new RegExp(name));
  });

  it("keeps the adapter definitions, their channels and routes and the separate HTTP host", async () => {
    const root = createAppModule(defaults);
    const reader = metadata.fork();
    const graph = inspectModuleGraph(root, reader, [], { deferInjected: true });
    const greeter = graph.modules.find((module) => module.name === "GreeterModule");
    const messaging = graph.uses.find(
      (use) => use.owner === greeter && use.module === MessagingModule,
    );
    const token = (messaging?.options as { adapter?: unknown } | undefined)?.adapter;
    const routes = registeredRoutes(
      graph.uses.filter((use): use is HttpUse => use.module === HttpModule && !use.deferred),
      reader,
    ).map((route: RegisteredHttpRoute) => [route.method, route.path, route.handler.name]);

    expect(graph.uses.filter((use) => use.owner === root).map((use) => use.module)).toEqual([
      greeter,
    ]);
    expect(greeter && reader.get(messagingDeclarations, greeter)).toEqual([
      { handlers: [SocketHelloHandler], channels: ["hello"] },
    ]);
    expect(greeter && reader.get(rpcDeclarations, greeter)).toMatchObject([
      {
        handlers: [JsonRpcHelloHandler],
        definition: { protocol: "jsonrpc", settings: { path: "/jsonrpc" } },
      },
      { handlers: [TrpcHelloHandler], definition: { protocol: "trpc" } },
    ]);
    expect(eventName(EventModule.getEvent(TrpcHelloHandler, reader))).toBe("trpc:query.hello");
    expect(eventName(EventModule.getEvent(JsonRpcHelloHandler, reader))).toBe("jsonrpc:hello");
    const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE"];
    expect(routes).toEqual([
      ...methods.map((method) => [method, "/:procedure", "TrpcHttpHandler"]),
      ...methods.map((method) => [method, "/jsonrpc", "JsonRpcHttpHandler"]),
    ]);

    const { providers } = createModuleRuntime().composer.compose(root, reader);
    const provider = providers.find((plan) => plan.provider.token === token)?.provider;
    if (provider === undefined || !("use" in provider)) {
      throw new Error("Missing Socket.IO adapter provider");
    }
    // Building the adapter does not listen; its options are private to the adapter.
    const { value: adapter } = drive(
      provider.use as () => Generator<unknown, SocketIoAdapter, unknown>,
      [new Server()],
    );
    expect(adapter).toBeInstanceOf(SocketIoAdapter);
    expect((adapter as unknown as { options: SocketIoOptions }).options).toMatchObject({
      port: 3003,
      events: ["hello"],
    });
  });
});

/** Steps a provider's `use` generator, answering each yielded key from `values`, and returns both. */
function drive(
  run: () => Generator<unknown, unknown, unknown>,
  values: readonly unknown[] = [],
): { readonly keys: readonly unknown[]; readonly value: unknown } {
  const iterator = run();
  const keys: unknown[] = [];
  let step = iterator.next();
  while (!step.done) {
    const yielded = step.value as { known?: { value: unknown } };
    keys.push(yielded);
    // A `Lazy` handle with a known value is answered with it, as the factory driver does.
    step = iterator.next(yielded?.known ? yielded.known.value : values[keys.length - 1]);
  }
  return { keys, value: step.value };
}
