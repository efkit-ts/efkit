import { once } from "node:events";
import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { NodeSchemaSource } from "../src/infrastructure/schemas/services/node-schema-source.service.js";

describe("schema source", () => {
  it("downloads bounded content, handles redirects, errors, timeouts and headers", async () => {
    const server = createServer((request, response) => {
      switch (request.url) {
        case "/json":
          response.end('{"ok":true}');
          break;
        case "/yaml":
          response.end("ok: true\n");
          break;
        case "/redirect":
          response.writeHead(302, { location: "/json" }).end();
          break;
        case "/large":
          response.writeHead(200, { "content-length": 11 * 1024 * 1024 }).end();
          break;
        case "/large-stream":
          response.writeHead(200);
          response.end(Buffer.alloc(10 * 1024 * 1024 + 1));
          break;
        case "/timeout":
          break;
        case "/header":
          response
            .writeHead(request.headers["authorization"] === "Bearer test" ? 200 : 401)
            .end("ok");
          break;
        default:
          response.writeHead(404).end();
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Missing test server address");
    }
    const base = `http://127.0.0.1:${address.port}`;
    const source = new NodeSchemaSource(5_000);
    try {
      expect(await source.read(`${base}/json`)).toBe('{"ok":true}');
      expect(await source.read(`${base}/yaml`)).toBe("ok: true\n");
      expect(await source.read(`${base}/redirect`)).toBe('{"ok":true}');
      expect(await source.read(`${base}/header`, "Authorization: Bearer test")).toBe("ok");
      await expect(source.read(`${base}/header`)).rejects.toThrow("HTTP 401");
      await expect(source.read(`${base}/missing`)).rejects.toThrow("HTTP 404");
      await expect(source.read(`${base}/large`)).rejects.toThrow("larger than 10 MiB");
      await expect(source.read(`${base}/large-stream`)).rejects.toThrow("larger than 10 MiB");
      await expect(new NodeSchemaSource(50).read(`${base}/timeout`)).rejects.toThrow(
        "cannot download",
      );
      await expect(source.read(`${base}/json`, "invalid")).rejects.toThrow("--header must look");
      await expect(source.read(`${base}/json`, "Authorization: secret\nbad")).rejects.toThrow(
        "Invalid --header name or value",
      );
      await expect(source.read("file:///tmp/schema")).rejects.toThrow(
        "unsupported schema location",
      );
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
