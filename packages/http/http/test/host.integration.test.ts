import { Module } from "@efkit/core";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import { serveApplication } from "#test-platform";
import { Get, Post, Sse, UseHttp, type HttpEventContext } from "../src/index.js";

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

    await serveApplication(Root, async (origin) => {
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

    await serveApplication(Root, async (origin) => {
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

    await serveApplication(Root, async (origin) => {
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
    await serveApplication(Root, async (origin) => {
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

  it("starts, serves, stops and releases its port", async () => {
    @Get("/ping")
    class Ping {
      handle() {
        return HttpServerResponse.text("pong");
      }
    }
    @Module()
    @UseHttp({ handlers: [Ping] })
    class Root {}

    let served = "";
    await serveApplication(Root, async (origin) => {
      served = origin;
      expect(await (await fetch(`${origin}/ping`)).text()).toBe("pong");
    });
    await expect(fetch(`${served}/ping`)).rejects.toThrow();
  });
});
