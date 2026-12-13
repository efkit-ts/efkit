import { once } from "node:events";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { schemaSource } from "./support/schema-source.js";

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
    const source = schemaSource(5_000);
    try {
      expect(await source.read(`${base}/json`)).toBe('{"ok":true}');
      expect(await source.read(`${base}/yaml`)).toBe("ok: true\n");
      expect(await source.read(`${base}/redirect`)).toBe('{"ok":true}');
      expect(await source.read(`${base}/header`, "Authorization: Bearer test")).toBe("ok");
      await expect(source.read(`${base}/header`)).rejects.toThrow("HTTP 401");
      await expect(source.read(`${base}/missing`)).rejects.toThrow("HTTP 404");
      await expect(source.read(`${base}/large`)).rejects.toThrow("larger than 10 MiB");
      await expect(source.read(`${base}/large-stream`)).rejects.toThrow("larger than 10 MiB");
      await expect(schemaSource(50).read(`${base}/timeout`)).rejects.toThrow("cannot download");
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
  it("reads a local schema and reports a missing file or a directory as unreadable", async () => {
    const directory = await mkdtemp(join(tmpdir(), "efkit-schema-source-"));
    try {
      const file = join(directory, "schema.graphql");
      await writeFile(file, "type Query { hello: String }");
      await mkdir(join(directory, "folder"));
      expect(await schemaSource().read(file)).toBe("type Query { hello: String }");
      for (const location of [join(directory, "missing.graphql"), join(directory, "folder")]) {
        const error = await schemaSource()
          .read(location)
          .then(
            () => undefined,
            (cause: unknown) => cause,
          );
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe(`cannot read ${location}`);
        // The platform error is kept as the cause, so callers can tell absent from unreadable.
        expect((error as Error).cause).toMatchObject({ reason: expect.anything() });
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
