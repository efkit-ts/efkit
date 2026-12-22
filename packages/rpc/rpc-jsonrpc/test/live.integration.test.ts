import type { ModuleClass } from "@efkit/core/contracts";
import type { EventContext } from "@efkit/events";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { Client, HTTPTransport, RequestManager } from "@open-rpc/client-js";
import { Cause, Context, Deferred, Effect, Exit, Fiber, Layer, Schema } from "effect";
import { HttpServer } from "effect/http";
import { describe, expect, it } from "vitest";
import { httpHost } from "#test-platform";
import { JsonRpcMethod, UseJsonRpc } from "../src/index.js";
import { schema } from "./support/schema.js";

/** Serves `root` on a real port, runs `body` with its origin once startup completed and returns the origin. */
async function runServer(
  root: ModuleClass,
  body: (origin: string) => Effect.Effect<void>,
): Promise<string> {
  let origin = "";
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(httpHost());
        origin = HttpServer.formatAddress(Context.get(services, HttpServer.HttpServer).address);
        const done = yield* Deferred.make<void>();
        @Module()
        @UseModule(root)
        class TestRoot {
          onApplicationExecute() {
            return body(origin).pipe(Effect.tap(() => Deferred.succeed(done, undefined)));
          }
        }
        const fiber = yield* Effect.forkScoped(
          createApplication(TestRoot, { app: { logger: { level: "None" } } }).pipe(
            Effect.provideContext(services),
          ),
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
  return origin;
}

describe("live JSON-RPC", () => {
  it("serves the OpenRPC client: single calls, batches, notifications and errors", async () => {
    const updated: number[][] = [];
    const Pair = Schema.Tuple([Schema.Number, Schema.Number]);
    @JsonRpcMethod("subtract")
    @schema.Payload(Pair)
    @schema.Response(Schema.Number)
    class Subtract {
      handle(context: EventContext<unknown, [number, number]>) {
        const [minuend, subtrahend] = context.payload!;
        return minuend - subtrahend;
      }
    }
    @JsonRpcMethod("subtractNamed")
    @schema.Payload(Schema.Struct({ subtrahend: Schema.Number, minuend: Schema.Number }))
    @schema.Response(Schema.Number)
    class SubtractNamed {
      handle(context: EventContext<unknown, { minuend: number; subtrahend: number }>) {
        return context.payload!.minuend - context.payload!.subtrahend;
      }
    }
    @JsonRpcMethod("sum")
    @schema.Payload(Schema.Array(Schema.Number))
    @schema.Response(Schema.Number)
    class Sum {
      handle(context: EventContext<unknown, number[]>) {
        return context.payload!.reduce((total, value) => total + value, 0);
      }
    }
    @JsonRpcMethod("update")
    @schema.Payload(Schema.Array(Schema.Number))
    @schema.Response(Schema.Void)
    class Update {
      handle(context: EventContext<unknown, number[]>) {
        updated.push(context.payload!);
      }
    }
    @JsonRpcMethod("divide")
    @schema.Payload(Pair)
    @schema.Response(Schema.Number)
    class Divide {
      handle(context: EventContext<unknown, [number, number]>) {
        const [minuend, divisor] = context.payload!;
        if (divisor === 0) {
          throw new Error("division by zero is not configured");
        }
        return minuend / divisor;
      }
    }
    @Module()
    @UseJsonRpc({ handlers: [Subtract, SubtractNamed, Sum, Update, Divide] }, { path: "/rpc" })
    class Root {}
    const origin = await runServer(Root, (origin) =>
      Effect.gen(function* () {
        const url = `${origin}/rpc`;
        const client = new Client(new RequestManager([new HTTPTransport(url)]));
        yield* Effect.promise(async () => {
          expect(await client.request({ method: "subtract", params: [42, 23] })).toBe(19);
          expect(
            await client.request({
              method: "subtractNamed",
              params: { subtrahend: 23, minuend: 42 },
            }),
          ).toBe(19);
          await client.notify({ method: "update", params: [1, 2, 3] });
          client.startBatch();
          const total = client.request({ method: "sum", params: [1, 2, 4] });
          const difference = client.request({ method: "subtract", params: [42, 23] });
          client.stopBatch();
          expect(await Promise.all([total, difference])).toEqual([7, 19]);
          await expect(client.request({ method: "divide", params: [1, 0] })).rejects.toMatchObject({
            code: -32603,
            message: "Internal error",
          });
          await expect(
            client.request({ method: "divide", params: ["bar", 1] }),
          ).rejects.toMatchObject({
            code: -32602,
            message: "Invalid params",
          });
          await expect(client.request({ method: "missing" })).rejects.toMatchObject({
            code: -32601,
            message: "Method not found",
          });
          const document = await client.request({ method: "rpc.discover" });
          expect(document).toMatchObject({ openrpc: "1.3.2", servers: [{ url: "/rpc" }] });
          client.close();
        });
      }),
    );
    expect(updated).toEqual([[1, 2, 3]]);
    await expect(fetch(origin)).rejects.toThrow();
  });

  it("aborts the running call when the client aborts its request", async () => {
    const started = Deferred.makeUnsafe<void>();
    const interrupted = Deferred.makeUnsafe<Fiber.Fiber<unknown, unknown>>();
    @JsonRpcMethod("wait")
    @schema.Payload(Schema.Struct({}))
    @schema.Response(Schema.Void)
    class Wait {
      handle() {
        return Deferred.succeed(started, undefined).pipe(
          Effect.andThen(Effect.never),
          Effect.onInterrupt(() =>
            Effect.withFiber((fiber) => Deferred.succeed(interrupted, fiber)),
          ),
        );
      }
    }
    @Module()
    @UseJsonRpc({ handlers: [Wait] }, { path: "/rpc" })
    class Root {}
    await runServer(Root, (origin) =>
      Effect.gen(function* () {
        const controller = new AbortController();
        const pending = fetch(`${origin}/rpc`, {
          method: "POST",
          body: '{"jsonrpc":"2.0","method":"wait","id":1}',
          signal: controller.signal,
        }).catch(() => undefined);
        yield* Deferred.await(started);
        controller.abort();
        const aborted = yield* Effect.promise(() => pending);
        const call = yield* Deferred.await(interrupted);
        // The interrupt hook runs before the dispatch leaves the bus.
        yield* Fiber.await(call);
        expect(aborted).toBeUndefined();
      }),
    );
  });
});
