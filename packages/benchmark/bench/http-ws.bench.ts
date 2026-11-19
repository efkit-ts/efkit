import { createModuleApplication } from "@effex/app";
import { Module } from "@effex/core";
import { FormBodyParser, Get, JsonBodyParser, Payload, Post, UseHttp } from "@effex/http";
import { layer } from "@effex/http-uws";
import { JsonCodec, On, PlaintextCodec, UseWS } from "@effex/ws";
import { Context, Effect, Exit, Layer, References, Schema, Scope } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { afterAll, beforeAll, expect, it } from "vitest";
import * as Uws from "uWebSockets.js";
import { ComparisonHttpClient } from "./fixtures/http-client.js";
import type { HttpPayloadContext } from "@effex/http";

const options = { time: 250, warmupTime: 100, iterations: 10, warmupIterations: 5 };
const payload = { body: Schema.Struct({ name: Schema.String, count: Schema.Number }) };
const body = JSON.stringify({ name: "Ada", count: 42 });

@Get("/health")
class Health {
  handle() {
    return HttpServerResponse.text("ok");
  }
}

@Post("/payload")
@Payload(payload)
class Validated {
  handle(context: HttpPayloadContext<typeof payload>) {
    return HttpServerResponse.jsonUnsafe(context.payload.body);
  }
}

@On("ping")
class Ping {
  handle() {
    return "pong";
  }
}

@Module()
@UseHttp({
  handlers: [Health, Validated],
  endpoints: [
    {
      method: "GET",
      path: "/manual",
      dispatch: () => Effect.sync(() => HttpServerResponse.text("ok")),
    },
  ],
})
@UseWS({ server: { url: "/socket" }, handlers: [Ping] })
class Root {}

const parser = new JsonBodyParser();
const formParser = new FormBodyParser();
const jsonCodec = JsonCodec;
const plaintextCodec = PlaintextCodec;
let scope: Scope.Closeable;
let url: string;
let socket: WebSocket;

function exchange(message: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const listeners = new AbortController();
    const timeout = setTimeout(() => {
      listeners.abort();
      reject(new Error("WebSocket response timed out"));
    }, 10_000);
    const finish = () => {
      clearTimeout(timeout);
      listeners.abort();
    };
    socket.addEventListener(
      "message",
      (event) => {
        finish();
        resolve(String(event.data));
      },
      { once: true, signal: listeners.signal },
    );
    socket.addEventListener(
      "error",
      (event) => {
        finish();
        reject(new Error("WebSocket response failed", { cause: event }));
      },
      { once: true, signal: listeners.signal },
    );
    socket.addEventListener(
      "close",
      () => {
        finish();
        reject(new Error("WebSocket closed before responding"));
      },
      { once: true, signal: listeners.signal },
    );
    try {
      socket.send(message);
    } catch (error) {
      finish();
      reject(error);
    }
  });
}

async function request(path: string, init?: RequestInit): Promise<string> {
  const response = await fetch(`${url}${path}`, init);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${path}`);
  }
  return response.text();
}

beforeAll(async () => {
  scope = await Effect.runPromise(Scope.make());
  const server = await Effect.runPromise(
    Layer.buildWithScope(layer({ port: 0 }), scope).pipe(
      Effect.map((services) => Context.get(services, HttpServer.HttpServer)),
    ),
  );
  url = HttpServer.formatAddress(server.address);
  await Effect.runPromise(
    createModuleApplication(Root, { config: { logger: { level: "None" } } }).pipe(
      Effect.provideService(HttpServer.HttpServer, server),
      Effect.provideService(Scope.Scope, scope),
      Effect.provideService(References.MinimumLogLevel, "None"),
    ),
  );
  socket = new WebSocket(`${url.replace("http:", "ws:")}/socket`);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener(
      "error",
      (event) => reject(new Error("WebSocket connection failed", { cause: event })),
      { once: true },
    );
  });
  expect(await request("/health")).toBe("ok");
  expect(
    JSON.parse(
      await request("/payload", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      }),
    ),
  ).toEqual({ name: "Ada", count: 42 });
  expect(await exchange("ping")).toBe("pong");
}, 30_000);

afterAll(async () => {
  if (socket?.readyState === WebSocket.OPEN) {
    await new Promise<void>((resolve) => {
      socket.addEventListener("close", () => resolve(), { once: true });
      socket.close();
    });
  }
  if (scope) {
    await Effect.runPromise(Scope.close(scope, Exit.void));
  }
}, 30_000);

it("payload parsing", async ({ bench }) => {
  await bench("JSON body parser with fresh web request", () => {
    const request = HttpServerRequest.fromWeb(
      new Request("http://localhost/payload", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      }),
    );
    return Effect.runPromise(parser.parse(request));
  }).run(options);
  await bench("form body parser with fresh web request", () => {
    const request = HttpServerRequest.fromWeb(
      new Request("http://localhost/payload", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "name=Ada&count=42",
      }),
    );
    return Effect.runPromise(formParser.parse(request));
  }).run(options);
  const decode = Schema.decodeUnknownEffect(payload.body);
  const input = { name: "Ada", count: 42 };
  await bench("schema validation of decoded body", () => Effect.runPromise(decode(input))).run(
    options,
  );
}, 120_000);

it("HTTP over loopback uWebSockets", async ({ bench }) => {
  await bench("GET route and event dispatch", () => request("/health")).run(options);
  await bench("POST JSON parse and payload validation", () =>
    request("/payload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    })).run(options);
}, 120_000);

it("WebSocket", async ({ bench }) => {
  const value = { eventName: "ping", id: 42 };
  const encoded = JSON.stringify(value);
  await bench("JSON encode", () => jsonCodec.encode(value)).run(options);
  await bench("JSON decode", () => jsonCodec.decode(encoded)).run(options);
  await bench("plaintext decode", () => plaintextCodec.decode("ping")).run(options);
  await bench("loopback ping/pong dispatch over uWebSockets", () => exchange("ping")).run(options);
}, 120_000);

it("GET text stack controls / node:http keep-alive / loopback / concurrency 1", async ({
  bench,
}) => {
  await using resources = new AsyncDisposableStack();
  const native = Uws.App().get("/health", (response) => {
    response.writeHeader("content-type", "text/plain; charset=utf-8").end("ok");
  });
  resources.defer(() => {
    native.close();
  });
  const port = await new Promise<number>((resolve, reject) =>
    native.listen("127.0.0.1", 0, (socket) =>
      socket ? resolve(Uws.us_socket_local_port(socket)) : reject(new Error("Cannot listen")),
    ),
  );
  const controlScope = await Effect.runPromise(Scope.make());
  resources.defer(() => Effect.runPromise(Scope.close(controlScope, Exit.void)));
  const minimal = await Effect.runPromise(
    Effect.gen(function* () {
      const services = yield* Layer.build(layer({ port: 0 }));
      const server = Context.get(services, HttpServer.HttpServer);
      yield* server.serve(
        Effect.map(HttpServerRequest.HttpServerRequest, (request) =>
          request.method === "GET" && request.url === "/health"
            ? HttpServerResponse.text("ok")
            : HttpServerResponse.empty({ status: 404 }),
        ),
      );
      return HttpServer.formatAddress(server.address);
    }).pipe(Effect.provideService(Scope.Scope, controlScope)),
  );
  const routed = await Effect.runPromise(
    Effect.gen(function* () {
      const services = yield* Layer.build(layer({ host: "127.0.0.1", port: 0 }));
      const server = Context.get(services, HttpServer.HttpServer);
      const router = yield* HttpRouter.make;
      yield* router.add("GET", "/health", () => Effect.sync(() => HttpServerResponse.text("ok")));
      yield* server.serve(router.asHttpEffect());
      return HttpServer.formatAddress(server.address);
    }).pipe(Effect.provideService(Scope.Scope, controlScope)),
  );
  const targets = [
    ["bare uWS", `http://127.0.0.1:${port}`, "/health"],
    ["Effect HttpServer / uWS", minimal, "/health"],
    ["Effect HttpRouter / uWS", routed, "/health"],
    ["Effex manual endpoint / uWS", url, "/manual"],
    ["Effex decorated route / uWS", url, "/health"],
  ] as const;
  const clients = targets.map(([name, origin, path]) => ({
    name,
    path,
    client: resources.use(new ComparisonHttpClient(origin)),
  }));
  for (const { client, path } of clients) {
    expect(await client.request(path)).toBe("ok");
  }
  for (let round = 0; round < clients.length; round++) {
    const ordered = [...clients.slice(round), ...clients.slice(0, round)];
    await bench.compare(
      ...ordered.map(({ name, client, path }) =>
        bench(`${name} / round ${round + 1}`, () => client.request(path)),
      ),
      { time: 500, warmupTime: 250, iterations: 10, warmupIterations: 5 },
    );
  }
}, 120_000);
