import type { ModuleClass } from "@efkit/core/contracts";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { Cause, Context, Deferred, Effect, Exit, Fiber, Layer } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import { testHost } from "#test-host";
import { Get, Post, Sse, UseHttp, type HttpEventContext } from "../src/index.js";

/** Serves `root` on the test host until `body` settles, then interrupts the application. */
function runServer(root: ModuleClass, body: (origin: string) => Promise<void>): Promise<void> {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(testHost());
        const origin = HttpServer.formatAddress(
          Context.get(services, HttpServer.HttpServer).address,
        );
        const done = yield* Deferred.make<void>();
        @Module()
        @UseModule(root)
        class TestRoot {
          onApplicationExecute() {
            return Effect.promise(() => body(origin)).pipe(Deferred.into(done));
          }
        }
        const fiber = yield* Effect.forkScoped(
          createApplication(TestRoot).pipe(Effect.provideContext(services)),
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

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, text: string) {
  const decoder = new TextDecoder();
  let received = "";
  while (!received.includes(text)) {
    const { done, value } = await reader.read();
    if (done) {
      throw new Error(`Stream ended before ${JSON.stringify(text)}; received ${received}`);
    }
    received += decoder.decode(value, { stream: true });
  }
  return received;
}

describe("HTTP on the test host", () => {
  it("round-trips status, headers, query string and JSON", async () => {
    @Get("/echo")
    class Echo {
      handle({ request }: HttpEventContext) {
        const query = new URL(request.url, "http://host").searchParams;
        return HttpServerResponse.jsonUnsafe(
          { name: query.get("name"), trace: request.headers["x-trace"] },
          { status: 201, headers: { "x-served-by": "efkit" } },
        );
      }
    }
    @Module()
    @UseHttp({ handlers: [Echo] })
    class Root {}

    await runServer(Root, async (origin) => {
      const response = await fetch(`${origin}/echo?name=a%20b`, { headers: { "x-trace": "t-1" } });
      expect(response.status).toBe(201);
      expect(response.headers.get("x-served-by")).toBe("efkit");
      expect(response.headers.get("content-type")).toMatch(/^application\/json/);
      expect(await response.json()).toEqual({ name: "a b", trace: "t-1" });
    });
  });

  it("reads a large JSON request body intact", async () => {
    @Post("/size")
    class Size {
      handle({ request }: HttpEventContext) {
        return request.json.pipe(
          Effect.map((body) => {
            const items = (body as { items: string[] }).items;
            return HttpServerResponse.jsonUnsafe({ count: items.length, last: items.at(-1) });
          }),
        );
      }
    }
    @Module()
    @UseHttp({ handlers: [Size] })
    class Root {}

    const items = Array.from({ length: 16_384 }, (_, i) => `item-${String(i).padStart(24, "0")}`);
    const payload = JSON.stringify({ items });
    expect(payload.length).toBeGreaterThan(512 * 1024);

    await runServer(Root, async (origin) => {
      const response = await fetch(`${origin}/size`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ count: items.length, last: items.at(-1) });
    });
  });

  it("delivers an SSE event before the handler produces the next", async () => {
    const release = Promise.withResolvers<void>();
    @Sse("/events")
    class Events {
      async *handle() {
        yield "first";
        await release.promise;
        yield "second";
      }
    }
    @Module()
    @UseHttp({ handlers: [Events] })
    class Root {}

    await runServer(Root, async (origin) => {
      const response = await fetch(`${origin}/events`);
      expect(response.headers.get("content-type")).toMatch(/^text\/event-stream/);
      const reader = response.body!.getReader();
      const first = await readUntil(reader, "data: first\n\n");
      expect(first).not.toContain("second");
      release.resolve();
      expect(await readUntil(reader, "data: second\n\n")).toContain("second");
      expect((await reader.read()).done).toBe(true);
    });
  });

  it("ends an open SSE stream when the application is interrupted", async () => {
    @Sse("/events")
    class Ticks {
      async *handle() {
        for (;;) {
          yield "tick";
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      }
    }
    @Module()
    @UseHttp({ handlers: [Ticks] })
    class Root {}

    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    await runServer(Root, async (origin) => {
      reader = (await fetch(`${origin}/events`)).body!.getReader();
      await readUntil(reader, "data: tick\n\n");
    });
    const drained = (async () => {
      for (;;) {
        if ((await reader!.read()).done) {
          return "ended";
        }
      }
    })().catch(() => "aborted");
    const hung = new Promise((resolve) => setTimeout(resolve, 2_000, "hung"));
    expect(await Promise.race([drained, hung])).not.toBe("hung");
  });
});
