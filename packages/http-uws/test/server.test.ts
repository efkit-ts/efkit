import type { Scope } from "effect";
import { ByteSize, Context, Effect, Layer, Option, Stream } from "effect";
import {
  Headers,
  HttpEffect,
  HttpIncomingMessage,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { describe, expect, it } from "vitest";
import { layer } from "../src/index.js";

type App = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

async function withServer(app: App, test: (url: string) => Promise<void>): Promise<void> {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(layer({ port: 0 }));
        const server = Context.get(services, HttpServer.HttpServer);
        yield* server.serve(app);
        yield* Effect.tryPromise(() => test(HttpServer.formatAddress(server.address)));
      }),
    ),
  );
}

describe("uWebSockets.js HTTP platform", () => {
  it("recognizes native routes from an independent Effect service", async () => {
    const routes = [
      {
        method: "GET",
        path: "/declared",
        paramNames: [],
        run: () => Effect.succeed(HttpServerResponse.text("native")),
      },
    ];
    const routeTable = Context.Service<typeof routes>("effex/http/NativeHttpRoutes");
    let fallbackCalls = 0;
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(layer({ port: 0 }));
          const server = Context.get(services, HttpServer.HttpServer);
          yield* server
            .serve(
              Effect.sync(() => {
                fallbackCalls++;
                return HttpServerResponse.text("fallback");
              }),
            )
            .pipe(Effect.provideService(routeTable, routes));
          const url = HttpServer.formatAddress(server.address);
          const response = yield* Effect.promise(() => fetch(`${url}/missing`));
          expect(response.status).toBe(404);
          expect(yield* Effect.promise(() => response.text())).toBe("");
          expect(fallbackCalls).toBe(0);
        }),
      ),
    );
  });

  it("upgrades HTTP requests and echoes text and binary WebSocket messages", async () => {
    const app = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      if (request.url !== "/socket") {
        return HttpServerResponse.text("http");
      }
      const socket = yield* request.upgrade;
      const reader = yield* socket.reader;
      const writer = yield* socket.writer;
      while (true) {
        const frames = yield* reader.pull;
        yield* writer.writeAll(frames);
      }
    }).pipe(Effect.interruptible);
    await withServer(app, async (url) => {
      expect(await (await fetch(url)).text()).toBe("http");
      const socket = new WebSocket(`${url.replace("http:", "ws:")}/socket`);
      socket.binaryType = "arraybuffer";
      await new Promise<void>((resolve, reject) => {
        socket.addEventListener("open", () => resolve(), { once: true });
        socket.addEventListener("error", reject, { once: true });
      });
      const receive = () =>
        new Promise<MessageEvent>((resolve) =>
          socket.addEventListener("message", resolve, { once: true }),
        );
      const text = receive();
      socket.send("hello");
      expect((await text).data).toBe("hello");
      const binary = receive();
      socket.send(new Uint8Array([0, 1, 255]));
      expect(new Uint8Array((await binary).data as ArrayBuffer)).toEqual(
        new Uint8Array([0, 1, 255]),
      );
      const closed = new Promise<void>((resolve) =>
        socket.addEventListener("close", () => resolve(), { once: true }),
      );
      socket.close();
      await closed;
    });
  });

  it("closes a WebSocket when unread messages exceed the bounded buffer", async () => {
    const app = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      yield* request.upgrade;
      yield* Effect.sleep("1 second");
      return HttpServerResponse.empty();
    }).pipe(Effect.interruptible);
    await withServer(app, async (url) => {
      const socket = new WebSocket(`${url.replace("http:", "ws:")}/slow`);
      const closed = new Promise<CloseEvent>((resolve) =>
        socket.addEventListener("close", resolve, { once: true }),
      );
      await new Promise<void>((resolve, reject) => {
        socket.addEventListener("open", () => resolve(), { once: true });
        socket.addEventListener("error", reject, { once: true });
      });
      for (let i = 0; i < 5; i++) {
        socket.send(new Uint8Array(16 * 1024));
      }
      expect((await closed).code).toBe(1009);
    });
  });

  it("interrupts a connection handler when the client disconnects without a pending read", async () => {
    const started = signal();
    const released = signal();
    let releaseCount = 0;
    const app = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      yield* request.upgrade;
      yield* Effect.acquireRelease(
        Effect.sync(() => started.resolve()),
        () =>
          Effect.sync(() => {
            releaseCount++;
            released.resolve();
          }),
      );
      return yield* Effect.never;
    }).pipe(Effect.interruptible);
    await withServer(app, async (url) => {
      const socket = new WebSocket(`${url.replace("http:", "ws:")}/disconnect`);
      await started.promise;
      const closed = new Promise<void>((resolve) =>
        socket.addEventListener("close", () => resolve(), { once: true }),
      );
      socket.close();
      await closed;
      await released.promise;
      expect(releaseCount).toBe(1);
    });
  });

  it("snapshots request metadata and retains asynchronously delivered body bytes", async () => {
    const body = "hello".repeat(40_000);
    await withServer(
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        yield* Effect.sleep("10 millis");
        const text = yield* request.text;
        expect(yield* request.text).toBe(text);
        return HttpServerResponse.jsonUnsafe({
          method: request.method,
          protocol: request.protocol,
          url: request.url,
          header: request.headers["x-test"],
          cookie: request.cookies.session,
          peer: Option.getOrUndefined(request.peerAddress),
          body: text,
        });
      }),
      async (url) => {
        const response = await fetch(`${url}/echo?name=Ada&name=Grace`, {
          method: "POST",
          headers: { "x-test": "snapshot", cookie: "session=example" },
          body,
        });
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
          method: "POST",
          protocol: "http",
          url: "/echo?name=Ada&name=Grace",
          header: "snapshot",
          cookie: "example",
          peer: "127.0.0.1",
          body,
        });
      },
    );
  });

  it("preserves status, multiple cookies and HEAD representation length", async () => {
    const response = HttpServerResponse.text("hello", { status: 201 }).pipe(
      HttpServerResponse.setCookieUnsafe("first", "one"),
      HttpServerResponse.setCookieUnsafe("second", "two"),
    );
    await withServer(Effect.succeed(response), async (url) => {
      const get = await fetch(url);
      expect(get.status).toBe(201);
      expect(get.headers.getSetCookie()).toHaveLength(2);
      expect(await get.text()).toBe("hello");
      const head = await fetch(url, { method: "HEAD" });
      expect(head.status).toBe(201);
      expect(head.headers.get("content-length")).toBe("5");
      expect(await head.text()).toBe("");
    });
  });

  it.each([204, 205, 304])("omits a %s response body", async (status) => {
    await withServer(
      Effect.succeed(HttpServerResponse.text("ignored", { status })),
      async (url) => {
        const response = await fetch(url);
        expect(response.status).toBe(status);
        expect(await response.text()).toBe("");
        if (status === 204) {
          expect(response.headers.get("content-length")).toBeNull();
        }
      },
    );
  });

  it("writes buffered byte views with backpressure and preserves empty responses", async () => {
    const source = new Uint8Array(8 * 1024 * 1024 + 2).fill(0xff);
    const bytes = source.subarray(1, -1);
    bytes[0] = 0;
    bytes[bytes.length - 1] = 1;
    await withServer(
      Effect.map(HttpServerRequest.HttpServerRequest, (request) =>
        request.url === "/empty"
          ? HttpServerResponse.uint8Array(new Uint8Array())
          : HttpServerResponse.uint8Array(bytes),
      ),
      async (url) => {
        const response = await fetch(url);
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(response.headers.get("content-length")).toBe(String(bytes.length));
        const actual = Buffer.from(await response.arrayBuffer());
        expect(actual.equals(bytes)).toBe(true);
        const empty = await fetch(`${url}/empty`);
        expect(empty.status).toBe(200);
        expect(empty.headers.get("content-length")).toBe("0");
        expect((await empty.arrayBuffer()).byteLength).toBe(0);
      },
    );
  });

  it.each([false, true])(
    "streams exact bytes with backpressure (content-length: %s)",
    async (knownLength) => {
      const count = 256;
      const size = 64 * 1024;
      let produced = 0;
      const body = Stream.fromAsyncIterable(
        (async function* () {
          for (let i = 0; i < count; i++) {
            produced++;
            yield new Uint8Array(size).fill(i);
          }
        })(),
        (cause) => cause,
      );
      await withServer(
        Effect.succeed(
          HttpServerResponse.stream(body, {
            contentLength: knownLength ? count * size : undefined,
          }),
        ),
        async (url) => {
          const response = await fetch(url);
          await new Promise((resolve) => setTimeout(resolve, 50));
          expect(produced).toBeLessThan(count);
          const bytes = new Uint8Array(await response.arrayBuffer());
          expect(bytes.byteLength).toBe(count * size);
          for (let i = 0; i < count; i++) {
            expect(bytes.subarray(i * size, (i + 1) * size)).toEqual(new Uint8Array(size).fill(i));
          }
        },
      );
    },
  );

  it("maps invalid JSON and body-size failures through Effect's HTTP errors", async () => {
    const app = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const json = yield* request.json;
      return HttpServerResponse.jsonUnsafe(json);
    }).pipe(Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(16)));
    await withServer(app, async (url) => {
      const invalid = await fetch(url, { method: "POST", body: "{" });
      expect(invalid.status).toBe(400);
      await invalid.arrayBuffer();
      const oversized = await fetch(url, { method: "POST", body: "x".repeat(100) });
      expect(oversized.status).toBe(413);
      await oversized.arrayBuffer();
      const valid = await fetch(url, { method: "POST", body: '{"ok":true}' });
      expect(await valid.json()).toEqual({ ok: true });
    });
  });

  it("returns an empty 500 if an unhandled pre-response hook fails before writing", async () => {
    const app = HttpEffect.appendPreResponseHandler(() => Effect.die(new Error("private"))).pipe(
      Effect.as(HttpServerResponse.text("not sent")),
    );
    await withServer(app, async (url) => {
      const response = await fetch(url);
      expect(response.status).toBe(500);
      expect(await response.text()).toBe("");
    });
  });

  it("shares native buffered bytes across modified request views without exposing mutable storage", async () => {
    const app = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const modified = request.modify({ url: "/modified" });
      const buffer = yield* modified.arrayBuffer;
      new Uint8Array(buffer).fill(0);
      const text = yield* request.text;
      expect(yield* modified.text).toBe(text);
      const parsed = yield* request.json;
      return HttpServerResponse.jsonUnsafe(parsed);
    });
    await withServer(app, async (url) => {
      const response = await fetch(url, { method: "POST", body: '{"name":"Ada"}' });
      expect(await response.json()).toEqual({ name: "Ada" });
    });
  });

  it("keeps the original request target and transport peer across rewritten views", async () => {
    const target = "//other.test/a%2Fb?name=a+b&name=%2B";
    await withServer(
      Effect.map(HttpServerRequest.HttpServerRequest, (request) => {
        const forwarded = request.modify({
          headers: Headers.fromInput({ cookie: "session=forwarded" }),
          remoteAddress: Option.some("203.0.113.1"),
          peerAddress: request.remoteAddress,
          protocol: "https",
        });
        const routed = forwarded.modify({ url: "/rewritten" });
        expect(routed.source).toBe(request.source);
        expect(routed.originalUrl).toBe(target);
        expect(routed.peerAddress).toEqual(Option.some("127.0.0.1"));
        expect(routed.remoteAddress).toEqual(Option.some("203.0.113.1"));
        expect(request.cookies.session).toBe("original");
        expect(routed.cookies.session).toBe("forwarded");
        return HttpServerResponse.jsonUnsafe([
          request.url,
          Option.getOrThrow(HttpServerRequest.toURL(request)).hostname,
          routed.url,
          routed.protocol,
        ]);
      }),
      async (url) => {
        const response = await fetch(url + target, { headers: { cookie: "session=original" } });
        expect(await response.json()).toEqual([target, "127.0.0.1", "/rewritten", "https"]);
      },
    );
  });

  it("decodes a multipart stream using the modified view's headers", async () => {
    await withServer(
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const view = request.modify({
          headers: Headers.set(
            request.headers,
            "content-type",
            "multipart/form-data; boundary=example",
          ),
        });
        const parts = yield* Stream.runCollect(view.multipartStream);
        return HttpServerResponse.jsonUnsafe(
          parts.map((part) => [part.key, part._tag === "Field" && part.value]),
        );
      }),
      async (url) => {
        const response = await fetch(url, {
          method: "POST",
          body: '--example\r\nContent-Disposition: form-data; name="who"\r\n\r\nAda\r\n--example--\r\n',
        });
        expect(await response.json()).toEqual([["who", "Ada"]]);
      },
    );
  });

  it("preserves form-body question marks and BOMs in the native buffered path", async () => {
    await withServer(
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        return HttpServerResponse.jsonUnsafe(yield* request.urlParamsBody);
      }),
      async (url) => {
        for (const [body, key] of [
          ["?name=Ada", "?name"],
          ["\uFEFFname=Ada", "\uFEFFname"],
        ] as const) {
          const response = await fetch(url, { method: "POST", body });
          expect(await response.json()).toMatchObject({ params: { [key]: "Ada" } });
        }
      },
    );
  });

  it("interrupts a disconnected request and finalizes its scoped resources", async () => {
    const started = signal();
    const released = signal();
    const app = Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() => started.resolve()),
        () => Effect.sync(() => released.resolve()),
      );
      return yield* Effect.never;
    }).pipe(Effect.interruptible);
    await withServer(app, async (url) => {
      const controller = new AbortController();
      const pending = fetch(url, { signal: controller.signal }).catch((cause: unknown) => cause);
      await started.promise;
      controller.abort();
      expect(await pending).toMatchObject({ name: "AbortError" });
      await released.promise;
    });
  });

  it("releases a streaming response's request scope when its reader disconnects", async () => {
    const released = signal();
    const app = Effect.gen(function* () {
      yield* Effect.acquireRelease(Effect.void, () => Effect.sync(() => released.resolve()));
      return HttpServerResponse.stream(
        Stream.concat(Stream.succeed(new Uint8Array([1, 2, 3])), Stream.never),
      );
    });
    await withServer(app, async (url) => {
      const controller = new AbortController();
      const response = await fetch(url, { signal: controller.signal });
      const reader = response.body!.getReader();
      expect((await reader.read()).value).toEqual(new Uint8Array([1, 2, 3]));
      controller.abort();
      await released.promise;
      reader.releaseLock();
    });
  });

  it("closes a response on stream failure instead of sending a second response", async () => {
    const failure = new Error("response stream failed");
    const app = Effect.succeed(
      HttpServerResponse.stream(
        Stream.concat(
          Stream.succeed(new Uint8Array([1, 2, 3])),
          Stream.fromEffect(Effect.sleep("10 millis").pipe(Effect.andThen(Effect.fail(failure)))),
        ),
      ),
    );
    await withServer(app, async (url) => {
      const response = await fetch(url);
      expect(response.status).toBe(200);
      await expect(response.arrayBuffer()).rejects.toThrow();
    });
  });

  it("awaits request finalizers on shutdown and releases the listening port", async () => {
    const started = signal();
    let released = false;
    let address = "";
    let pending: Promise<boolean> | undefined;
    const app = Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() => started.resolve()),
        () =>
          Effect.sleep("10 millis").pipe(
            Effect.andThen(
              Effect.sync(() => {
                released = true;
              }),
            ),
          ),
      );
      return yield* Effect.never;
    }).pipe(Effect.interruptible);
    await withServer(app, async (url) => {
      address = url;
      pending = fetch(url).then(
        () => false,
        () => true,
      );
      await started.promise;
    });
    expect(released).toBe(true);
    expect(await pending).toBe(true);
    await expect(fetch(address)).rejects.toThrow();
    await Effect.runPromise(
      Effect.scoped(Layer.build(layer({ port: Number(new URL(address).port) }))),
    );
  });

  it("reports listen failures and rejects invalid addresses", async () => {
    await withServer(Effect.succeed(HttpServerResponse.empty()), async (url) => {
      await expect(
        Effect.runPromise(Effect.scoped(Layer.build(layer({ port: Number(new URL(url).port) })))),
      ).rejects.toMatchObject({ _tag: "ServeError" });
    });
    await expect(
      Effect.runPromise(Effect.scoped(Layer.build(layer({ host: "not-an-ip", port: 0 })))),
    ).rejects.toMatchObject({ _tag: "ServeError" });
  });
});
