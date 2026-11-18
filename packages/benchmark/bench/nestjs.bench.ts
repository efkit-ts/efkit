import { afterAll, beforeAll, expect, it } from "vitest";
import { createEffexComparison } from "./fixtures/effex-comparison.js";
import { createNestComparison } from "./fixtures/nestjs-comparison.js";

const options = { time: 500, warmupTime: 250, iterations: 10, warmupIterations: 5 };
const payload = { name: "Ada", count: 42 };
const body = JSON.stringify(payload);
const ping = JSON.stringify({ event: "ping", data: 42 });
const message = { eventName: "order", id: 42 };
const record = new TextEncoder().encode(JSON.stringify(message));
type Fixture = Awaited<ReturnType<typeof createEffexComparison>>;
type Endpoint = { name: string; fixture: Fixture; socket: WebSocket };
let resources: AsyncDisposableStack;
const profiles = [false, true];
const endpoints = new Map<boolean, Endpoint[]>();

async function connect(url: string): Promise<WebSocket> {
  const socket = new WebSocket(`${url.replace("http:", "ws:")}/socket`);
  resources.defer(async () => {
    if (socket.readyState === WebSocket.CLOSED) {
      return;
    }
    const closed = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("WebSocket close timed out")), 10_000);
      socket.addEventListener(
        "close",
        () => {
          clearTimeout(timeout);
          resolve();
        },
        { once: true },
      );
    });
    socket.close();
    await closed;
  });
  await new Promise<void>((resolve, reject) => {
    const listeners = new AbortController();
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      listeners.abort();
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    };
    const timeout = setTimeout(() => finish(new Error("WebSocket connection timed out")), 10_000);
    socket.addEventListener("open", () => finish(), { once: true, signal: listeners.signal });
    socket.addEventListener(
      "error",
      (event) => finish(new Error("WebSocket connection failed", { cause: event })),
      { once: true, signal: listeners.signal },
    );
  });
  return socket;
}

function exchange(socket: WebSocket): Promise<string> {
  return new Promise((resolve, reject) => {
    const listeners = new AbortController();
    const finish = (error?: Error, value?: string) => {
      clearTimeout(timeout);
      listeners.abort();
      if (error) {
        reject(error);
      } else {
        resolve(value!);
      }
    };
    const timeout = setTimeout(() => finish(new Error("WebSocket reply timed out")), 10_000);
    socket.addEventListener("message", (event) => finish(undefined, String(event.data)), {
      once: true,
      signal: listeners.signal,
    });
    socket.addEventListener(
      "error",
      (event) => finish(new Error("WebSocket request failed", { cause: event })),
      { once: true, signal: listeners.signal },
    );
    socket.addEventListener("close", () => finish(new Error("WebSocket closed before replying")), {
      once: true,
      signal: listeners.signal,
    });
    try {
      socket.send(ping);
    } catch (error) {
      clearTimeout(timeout);
      listeners.abort();
      reject(error);
    }
  });
}

async function request(fixture: Fixture, path: string, init?: RequestInit): Promise<string> {
  const response = await fetch(`${fixture.url}${path}`, {
    ...init,
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  if (response.status !== 200) {
    throw new Error(`HTTP ${response.status} for ${path}: ${text}`);
  }
  return text;
}

const post = { method: "POST", headers: { "content-type": "application/json" }, body };

beforeAll(async () => {
  resources = new AsyncDisposableStack();
  for (const matchedMiddleware of profiles) {
    const effex = await createEffexComparison(resources, matchedMiddleware);
    const nest = await createNestComparison(resources, matchedMiddleware);
    const entries: Endpoint[] = [];
    endpoints.set(matchedMiddleware, entries);
    for (const [name, fixture] of [
      ["Effex / uWebSockets", effex],
      ["NestJS / Fastify + ws", nest],
    ] as const) {
      const checkMiddleware = (count: number) => {
        const expected = matchedMiddleware ? count : 0;
        expect(fixture.middleware()).toEqual({
          before: expected,
          after: expected,
          released: expected,
          active: 0,
        });
      };
      const socket = await connect(fixture.url);
      entries.push({ name, fixture, socket });
      expect(await request(fixture, "/health")).toBe("ok");
      checkMiddleware(1);
      expect(JSON.parse(await request(fixture, "/payload", post))).toEqual(payload);
      checkMiddleware(2);
      expect(JSON.parse(await exchange(socket))).toEqual({ event: "pong", data: 42 });
      checkMiddleware(3);
      await fixture.publish(message);
      expect(fixture.published()).toBe(JSON.stringify(message));
      checkMiddleware(3);
      await fixture.consume(record);
      expect(fixture.received()).toEqual({ count: 1, last: message });
      checkMiddleware(4);
    }
  }
}, 30_000);

afterAll(async () => {
  await resources?.disposeAsync();
}, 30_000);

const workloads = [
  {
    name: "HTTP GET text / loopback / concurrency 1",
    run: ({ fixture }: Endpoint) => request(fixture, "/health"),
  },
  {
    name: "HTTP POST JSON echo / loopback / concurrency 1",
    run: ({ fixture }: Endpoint) => request(fixture, "/payload", post),
  },
  {
    name: "WebSocket JSON ping/pong / loopback / concurrency 1",
    run: ({ socket }: Endpoint) => exchange(socket),
  },
  {
    name: "Messaging JSON publication / in-memory sink / no delivery",
    publication: true,
    run: ({ fixture }: Endpoint) => fixture.publish(message),
  },
  {
    name: "Messaging JSON consumption and dispatch / in-memory / no broker",
    run: ({ fixture }: Endpoint) => fixture.consume(record),
  },
];

for (const matchedMiddleware of profiles) {
  for (const workload of workloads) {
    if (matchedMiddleware && "publication" in workload) {
      continue;
    }
    const suffix = matchedMiddleware ? " / matched middleware" : "";
    it(`NestJS comparison: ${workload.name}${suffix}`, async ({ bench }) => {
      const entries = endpoints.get(matchedMiddleware);
      if (!entries) {
        throw new Error("Missing comparison endpoints");
      }
      for (let round = 1; round <= 4; round++) {
        const ordered = round % 2 === 1 ? entries : entries.toReversed();
        await bench.compare(
          ...ordered.map((endpoint) =>
            bench(`${endpoint.name} / round ${round}`, () => workload.run(endpoint)),
          ),
          options,
        );
      }
    }, 120_000);
  }
}
