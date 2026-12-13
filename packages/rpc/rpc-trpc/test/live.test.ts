import type { ApplicationOptions } from "@efkit/app";
import type { ModuleClass } from "@efkit/core/contracts";
import type { EventContext } from "@efkit/events";
import { NodeHttpServer } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import {
  documentation,
  Module,
  serviceKey,
  SetMetadata,
  UseLayer,
  UseModule,
  createToken,
} from "@efkit/core";
import { EventModule, EventPriority, Middleware, OnStage } from "@efkit/events";
import { RpcLifecycle, UseRpc } from "@efkit/rpc";
import { createTRPCUntypedClient, httpBatchLink, httpBatchStreamLink } from "@trpc/client";
import { Cause, Deferred, Effect, Exit, Fiber, Layer, Schema } from "effect";
import { Server } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { Procedure, TrpcAdapter, UseTrpc, trpcServer } from "../src/index.js";

/** `@Payload` and `@Response` as `@efkit/schema/trpc` declares them, without a test-only dependency on it. */
const Payload = (model: Schema.Constraint) => SetMetadata(documentation.payload, model);
const Response = (model: Schema.Constraint) =>
  SetMetadata(documentation.responses, [Object.freeze({ model })]);

async function runServer(
  root: ModuleClass,
  server: Server,
  body: Effect.Effect<void>,
  options?: ApplicationOptions,
): Promise<void> {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const done = yield* Deferred.make<void>();
        @Module()
        @UseModule(root)
        class TestRoot {
          onApplicationExecute() {
            return body.pipe(Effect.tap(() => Deferred.succeed(done, undefined)));
          }
        }
        const services = yield* Layer.build(NodeHttpServer.layer(() => server, { port: 0 }));
        const fiber = yield* Effect.forkScoped(
          createApplication(TestRoot, options).pipe(Effect.provideContext(services)),
        );
        yield* Effect.raceFirst(Deferred.await(done), Fiber.await(fiber));
        yield* Fiber.interrupt(fiber);
        const exit = yield* Fiber.await(fiber);
        if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
          return yield* Effect.failCause(exit.cause);
        }
        if (!(yield* Deferred.isDone(done))) {
          return yield* Effect.die(new Error("Application exited before the test body completed"));
        }
      }),
    ),
  );
}

/** The rejection and every cause below it, so a wrapped startup failure can be matched. */
async function failure(promise: Promise<unknown>): Promise<string> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  const pending: unknown[] = [caught];
  const text: string[] = [];
  for (let error = pending.pop(); error !== undefined; error = pending.pop()) {
    text.push(error instanceof Error ? `${error.name}: ${error.message}` : "");
    pending.push(
      (error as Error).cause,
      ...(Array.isArray((error as AggregateError).errors) ? (error as AggregateError).errors : []),
    );
  }
  return text.join(" | ");
}

describe("live tRPC", () => {
  it("propagates startup, body, and shutdown failures from the server fiber", async () => {
    const startupError = new Error("startup failure");
    const bodyError = new Error("body failure");
    const shutdownError = new Error("shutdown failure");
    @Module()
    class StartupFailure {
      onStartupStart() {
        throw startupError;
      }
    }
    @Module()
    class BodyFailure {}
    @Module()
    @UseTrpc({ handlers: [] })
    class ShutdownFailure {
      onShutdownStop() {
        throw shutdownError;
      }
    }
    await expect(runServer(StartupFailure, new Server(), Effect.void)).rejects.toBe(startupError);
    await expect(runServer(BodyFailure, new Server(), Effect.die(bodyError))).rejects.toBe(
      bodyError,
    );
    await expect(runServer(ShutdownFailure, new Server(), Effect.void)).rejects.toBe(shutdownError);
  });

  it("serves official batched queries and mutations, validates schemas and closes the host", async () => {
    const server = new Server();
    const input = Schema.Struct({ name: Schema.String });
    const output = Schema.Struct({ greeting: Schema.String });
    const stages: string[] = [];
    @Middleware()
    class Stages {
      @OnStage(RpcLifecycle, "guard", { priority: EventPriority.FIRST })
      inspect(context: EventContext<unknown, { name: string }>) {
        expect(typeof context.payload?.name).toBe("string");
        stages.push("inspect");
      }

      @OnStage(RpcLifecycle, "result", { priority: EventPriority.LAST })
      audit() {
        stages.push("audit");
      }
    }
    @Procedure("hello", "query")
    @Payload(input)
    @Response(output)
    class Hello {
      handle(context: EventContext<unknown, { name: string }>) {
        return Effect.succeed({ greeting: `Hello ${context.payload!.name}` });
      }
    }
    @Procedure("save", "mutation")
    @Payload(input)
    @Response(output)
    class Save {
      async handle(context: EventContext<unknown, { name: string }>) {
        return { greeting: `Saved ${context.payload!.name}` };
      }
    }
    @Module()
    @UseRpc({ adapter: trpcServer(), handlers: [Hello, Save] })
    @UseModule(EventModule.configure({ middleware: [Stages] }))
    class Root {}
    const listen = vi.spyOn(server, "listen");
    expect(listen).not.toHaveBeenCalled();
    await runServer(
      Root,
      server,
      Effect.gen(function* () {
        const address = server.address();
        if (!address || typeof address === "string") {
          throw new Error("Expected TCP address");
        }
        const client = createTRPCUntypedClient({
          links: [httpBatchLink({ url: `http://127.0.0.1:${address.port}` })],
        });
        yield* Effect.promise(async () => {
          expect(
            await Promise.all([
              client.query("hello", { name: "Ada" }),
              client.query("hello", { name: "Lin" }),
            ]),
          ).toEqual([{ greeting: "Hello Ada" }, { greeting: "Hello Lin" }]);
          expect(await client.mutation("save", { name: "Ada" })).toEqual({
            greeting: "Saved Ada",
          });
          await expect(client.query("hello", { name: 42 })).rejects.toThrow();
        });
      }),
    );
    expect(server.listening).toBe(false);
    expect(server.listenerCount("request")).toBe(0);
    expect(stages.filter((stage) => stage === "inspect")).toHaveLength(3);
    expect(stages.filter((stage) => stage === "audit")).toHaveLength(3);
  });

  it("shares one adapter between modules and rejects missing providers", async () => {
    const server = new Server();
    const missing = createToken<TrpcAdapter>("missing-adapter");
    const listen = vi.spyOn(server, "listen");
    const input = Schema.Struct({ name: Schema.String });
    @Procedure("one", "query")
    @Payload(input)
    @Response(input)
    class One {
      handle(context: EventContext<unknown, { name: string }>) {
        return context.payload;
      }
    }
    @Procedure("two", "query")
    @Payload(input)
    @Response(input)
    class Two {
      handle(context: EventContext<unknown, { name: string }>) {
        return context.payload;
      }
    }
    const shared = trpcServer();
    @Module()
    @UseRpc({ adapter: shared, handlers: [] })
    class Listener {}
    @Module()
    @UseModule(Listener)
    @UseRpc({ adapter: shared.token, handlers: [One] })
    class First {}
    @Module()
    @UseModule(Listener)
    @UseRpc({ adapter: shared.token, handlers: [Two] })
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await runServer(
      Root,
      server,
      Effect.gen(function* () {
        expect(listen).toHaveBeenCalledOnce();
        const address = server.address();
        if (!address || typeof address === "string") {
          throw new Error("Expected TCP address");
        }
        const client = createTRPCUntypedClient({
          links: [httpBatchLink({ url: `http://127.0.0.1:${address.port}` })],
        });
        expect(
          yield* Effect.promise(() =>
            Promise.all([
              client.query("one", { name: "Ada" }),
              client.query("two", { name: "Lin" }),
            ]),
          ),
        ).toEqual([{ name: "Ada" }, { name: "Lin" }]);
      }),
    );
    @Module()
    @UseRpc({ adapter: missing, handlers: [] })
    class Missing {}
    await expect(Effect.runPromise(createApplication(Missing))).rejects.toThrow("Missing provider");
    expect(listen).toHaveBeenCalledOnce();
    // @ts-expect-error HTTP connections cannot be arbitrary objects.
    expect(() => trpcServer({ connection: {} })).toThrow(TypeError);
    // @ts-expect-error An adapter is required.
    expect(() => UseRpc({ handlers: [] })).toThrow("requires an adapter");
  });

  it("UseTrpc is UseRpc with the server options inline", async () => {
    const server = new Server();
    const input = Schema.Struct({ name: Schema.String });
    @Procedure("echo", "query")
    @Payload(input)
    @Response(input)
    class Echo {
      handle(context: EventContext<unknown, { name: string }>) {
        return context.payload;
      }
    }
    @Module()
    @UseTrpc({ handlers: [Echo] })
    class Root {}
    await runServer(
      Root,
      server,
      Effect.gen(function* () {
        const address = server.address();
        if (!address || typeof address === "string") {
          throw new Error("Expected TCP address");
        }
        const client = createTRPCUntypedClient({
          links: [httpBatchLink({ url: `http://127.0.0.1:${address.port}` })],
        });
        expect(yield* Effect.promise(() => client.query("echo", { name: "Ada" }))).toEqual({
          name: "Ada",
        });
      }),
    );
  });

  it("serves procedures under the configured base path", async () => {
    const server = new Server();
    const input = Schema.Struct({ name: Schema.String });
    @Procedure("echo", "query")
    @Payload(input)
    @Response(input)
    class Echo {
      handle(context: EventContext<unknown, { name: string }>) {
        return context.payload;
      }
    }
    @Module()
    @UseTrpc(
      {
        handlers: [Echo],
      },
      {
        basePath: "/api",
      },
    )
    class Root {}
    await runServer(
      Root,
      server,
      Effect.gen(function* () {
        const address = server.address();
        if (!address || typeof address === "string") {
          throw new Error("Expected TCP address");
        }
        const client = createTRPCUntypedClient({
          links: [httpBatchLink({ url: `http://127.0.0.1:${address.port}/api` })],
        });
        expect(yield* Effect.promise(() => client.query("echo", { name: "Ada" }))).toEqual({
          name: "Ada",
        });
      }),
    );
  });

  it("UseTrpc resolves its base path from a generator and answers 404 outside it", async () => {
    const server = new Server();
    const Prefix = createToken<{ readonly path: string }>("trpc-prefix");
    const input = Schema.Struct({ name: Schema.String });
    @Procedure("echo", "query")
    @Payload(input)
    @Response(input)
    class Echo {
      handle(context: EventContext<unknown, { name: string }>) {
        return context.payload;
      }
    }
    @Module()
    @UseLayer(Prefix, { path: "/api/" })
    @UseTrpc({ handlers: [Echo] }, function* () {
      return { basePath: (yield* serviceKey(Prefix)).path };
    })
    class Root {}
    await runServer(
      Root,
      server,
      Effect.gen(function* () {
        const address = server.address();
        if (!address || typeof address === "string") {
          throw new Error("Expected TCP address");
        }
        const origin = `http://127.0.0.1:${address.port}`;
        const client = createTRPCUntypedClient({
          links: [httpBatchLink({ url: `${origin}/api` })],
        });
        expect(yield* Effect.promise(() => client.query("echo", { name: "Ada" }))).toEqual({
          name: "Ada",
        });
        for (const path of ["/other/echo", "/api/echo/extra", "/api", "/echo"]) {
          const response = yield* Effect.promise(() => fetch(`${origin}${path}`));
          expect(response.status, path).toBe(404);
          yield* Effect.promise(() => response.arrayBuffer());
        }
      }),
    );
  });

  it("a generator that reads nothing mounts the exact route and describes the document", async () => {
    const server = new Server();
    const input = Schema.Struct({ name: Schema.String });
    @Procedure("echo", "query")
    @Payload(input)
    @Response(input)
    class Echo {
      handle(context: EventContext<unknown, { name: string }>) {
        return context.payload;
      }
    }
    const definition = trpcServer(function* () {
      return { basePath: "/static/" };
    });
    expect(definition.settings).toEqual({ basePath: "/static/" });
    @Module()
    @UseRpc({ adapter: definition, handlers: [Echo] })
    class Root {}
    await runServer(
      Root,
      server,
      Effect.gen(function* () {
        const address = server.address();
        if (!address || typeof address === "string") {
          throw new Error("Expected TCP address");
        }
        const origin = `http://127.0.0.1:${address.port}`;
        const client = createTRPCUntypedClient({
          links: [httpBatchLink({ url: `${origin}/static` })],
        });
        expect(yield* Effect.promise(() => client.query("echo", { name: "Ada" }))).toEqual({
          name: "Ada",
        });
        const outside = yield* Effect.promise(() => fetch(`${origin}/other/echo`));
        expect(outside.status).toBe(404);
        yield* Effect.promise(() => outside.arrayBuffer());
      }),
    );
  });

  it("validates the base path a generator reads when the adapter is acquired", async () => {
    const Prefix = createToken<{ readonly path: string }>("trpc-prefix");
    const lazy = trpcServer(function* () {
      return { basePath: (yield* serviceKey(Prefix)).path };
    });
    expect(lazy.settings).toBeUndefined();
    const input = Schema.Struct({ name: Schema.String });
    @Procedure("echo", "query")
    @Payload(input)
    @Response(input)
    class Echo {
      handle(context: EventContext<unknown, { name: string }>) {
        return context.payload;
      }
    }
    @Module()
    @UseLayer(Prefix, { path: "relative" })
    @UseRpc({ adapter: lazy, handlers: [Echo] })
    class Invalid {}
    const services = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(NodeHttpServer.layer(() => new Server(), { port: 0 }));
        }),
      ),
    );
    expect(
      await failure(
        Effect.runPromise(createApplication(Invalid).pipe(Effect.provideContext(services))),
      ),
    ).toContain("tRPC basePath must be an absolute path");
    expect(() =>
      trpcServer(function* () {
        return { connection: {} } as never;
      }),
    ).toThrow("tRPC uses the application's HTTP server");
    expect(() =>
      trpcServer(function* () {
        return { basePath: "relative" } as never;
      }),
    ).toThrow("tRPC basePath must be an absolute path");
  });

  it("keeps streamed batches alive until their responses are consumed", async () => {
    const server = new Server();
    @Procedure("slow", "query")
    @Payload(Schema.String)
    @Response(Schema.String)
    class Slow {
      handle(context: EventContext<unknown, string>) {
        return Effect.sleep("30 millis").pipe(Effect.as(context.payload!));
      }
    }
    @Module()
    @UseTrpc({ handlers: [Slow] })
    class Root {}
    await runServer(
      Root,
      server,
      Effect.gen(function* () {
        const address = server.address();
        if (!address || typeof address === "string") {
          throw new Error("Expected TCP address");
        }
        const client = createTRPCUntypedClient({
          links: [httpBatchStreamLink({ url: `http://127.0.0.1:${address.port}` })],
        });
        expect(
          yield* Effect.promise(() =>
            Promise.all([client.query("slow", "one"), client.query("slow", "two")]),
          ),
        ).toEqual(["one", "two"]);
      }),
    );
  });

  it("decodes and encodes schemas inside the existing RPC middleware lifecycle", async () => {
    const server = new Server();
    const model = Schema.Struct({ count: Schema.FiniteFromString });
    const stages: string[] = [];
    @Middleware()
    class Inspect {
      @OnStage(RpcLifecycle, "guard", { priority: EventPriority.FIRST })
      guard(context: EventContext<unknown, { count: number }>) {
        expect(context.payload).toEqual({ count: 42 });
        stages.push("guard");
      }

      @OnStage(RpcLifecycle, "result", { priority: EventPriority.LAST })
      result(context: EventContext) {
        expect(context.result).toEqual({ count: 42 });
        context.result = { count: 43 };
        stages.push("result");
      }
    }
    @Procedure("convert", "query")
    @Payload(model)
    @Response(model)
    class Convert {
      handle(context: EventContext<unknown, { count: number }>) {
        return context.payload;
      }
    }
    @Module()
    @UseTrpc({ handlers: [Convert], middleware: [Inspect] })
    class Root {}
    await runServer(
      Root,
      server,
      Effect.gen(function* () {
        const address = server.address();
        if (!address || typeof address === "string") {
          throw new Error("Expected TCP address");
        }
        const client = createTRPCUntypedClient({
          links: [httpBatchLink({ url: `http://127.0.0.1:${address.port}` })],
        });
        expect(yield* Effect.promise(() => client.query("convert", { count: "42" }))).toEqual({
          count: "43",
        });
        yield* Effect.promise(() =>
          expect(client.query("convert", { count: "invalid" })).rejects.toThrow(),
        );
      }),
      { app: { logger: { level: "None" } } },
    );
    expect(stages).toEqual(["guard", "result"]);
  });
});
