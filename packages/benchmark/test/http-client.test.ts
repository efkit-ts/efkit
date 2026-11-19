import { once } from "node:events";
import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { ComparisonHttpClient } from "../bench/fixtures/http-client.js";
import type { RequestListener, Server } from "node:http";

async function withServer(
  listener: RequestListener,
  test: (url: string, server: Server) => Promise<void>,
): Promise<void> {
  const server = createServer(listener);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected loopback server address");
  }
  try {
    await test(`http://127.0.0.1:${address.port}`, server);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

describe("comparison HTTP client", () => {
  it("reuses its connection and reads complete UTF-8 GET and JSON POST bodies", async () => {
    const body = JSON.stringify({ name: "Gr\u00e2ce", count: 42 });
    await withServer(
      (request, response) => {
        if (request.method === "GET") {
          response.write("o");
          queueMicrotask(() => response.end("k"));
          return;
        }
        expect(request.headers["content-length"]).toBe(String(Buffer.byteLength(body)));
        expect(request.headers["content-type"]).toBe("application/json");
        request.pipe(response);
      },
      async (url, server) => {
        let connections = 0;
        const closed = Promise.withResolvers<void>();
        server.on("connection", (socket) => {
          connections++;
          socket.once("close", () => closed.resolve());
        });
        const client = new ComparisonHttpClient(url);
        try {
          expect(await client.request("/health")).toBe("ok");
          expect(
            await client.request("/payload", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body,
            }),
          ).toBe(body);
          expect(connections).toBe(1);
        } finally {
          client[Symbol.dispose]();
        }
        await closed.promise;
      },
    );
  });

  it("rejects unsuccessful status codes with their response body", async () => {
    await withServer(
      (_request, response) => response.writeHead(503).end("unavailable"),
      async (url) => {
        using client = new ComparisonHttpClient(url);
        await expect(client.request("/health")).rejects.toThrow(
          "HTTP 503 for /health: unavailable",
        );
      },
    );
  });

  it("rejects truncated responses instead of completing the measurement", async () => {
    await withServer(
      (_request, response) => {
        response.writeHead(200, { "content-length": 20 });
        response.write("partial");
        setImmediate(() => response.destroy());
      },
      async (url) => {
        using client = new ComparisonHttpClient(url);
        await expect(client.request("/health")).rejects.toThrow();
      },
    );
  });

  it("aborts stalled operations and can make another request afterward", async () => {
    await withServer(
      (request, response) => {
        if (request.url === "/health") {
          response.end("ok");
        }
      },
      async (url) => {
        using client = new ComparisonHttpClient(url);
        await expect(
          client.request("/stall", { signal: AbortSignal.timeout(20) }),
        ).rejects.toMatchObject({ name: "AbortError" });
        expect(await client.request("/health")).toBe("ok");
      },
    );
  });
});
