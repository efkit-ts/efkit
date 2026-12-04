import { Context, Effect, Layer } from "effect";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { get, request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { layer } from "../src/index.js";

describe("uWS HTTPS", () => {
  it("serves HTTPS and upgrades secure WebSockets using the configured certificate", async () => {
    const directory = await mkdtemp(join(tmpdir(), "efkit-tls-test-"));
    const keyFile = join(directory, "server.key");
    const certFile = join(directory, "server.crt");
    try {
      execFileSync(
        "openssl",
        [
          "req",
          "-x509",
          "-newkey",
          "rsa:2048",
          "-nodes",
          "-keyout",
          keyFile,
          "-out",
          certFile,
          "-days",
          "1",
          "-subj",
          "/CN=localhost",
          "-addext",
          "subjectAltName=IP:127.0.0.1,DNS:localhost",
        ],
        { stdio: "ignore" },
      );
      const ca = await readFile(certFile);
      let websocketProtocol: string | undefined;
      const app = Effect.gen(function* () {
        const incoming = yield* HttpServerRequest.HttpServerRequest;
        if (incoming.url === "/socket") {
          websocketProtocol = incoming.protocol;
          const socket = yield* incoming.upgrade;
          const reader = yield* socket.reader;
          const writer = yield* socket.writer;
          while (true) {
            yield* writer.writeAll(yield* reader.pull);
          }
        }
        return HttpServerResponse.jsonUnsafe({ protocol: incoming.protocol });
      }).pipe(Effect.interruptible);

      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const services = yield* Layer.build(layer({ port: 0, tls: { keyFile, certFile } }));
            const server = Context.get(services, HttpServer.HttpServer);
            yield* server.serve(app);
            const url = HttpServer.formatAddress(server.address).replace(/^http:/, "https:");
            yield* Effect.tryPromise(
              () =>
                new Promise<void>((resolve, reject) => {
                  const req = get(url, { ca }, (response) => {
                    let body = "";
                    response.setEncoding("utf8");
                    response.on("data", (chunk: string) => {
                      body += chunk;
                    });
                    response.on("error", reject);
                    response.on("end", () => {
                      try {
                        expect(response.statusCode).toBe(200);
                        expect(JSON.parse(body)).toEqual({ protocol: "https" });
                        resolve();
                      } catch (error) {
                        reject(error);
                      }
                    });
                  });
                  req.on("error", reject);
                }),
            );
            yield* Effect.tryPromise(
              () =>
                new Promise<void>((resolve, reject) => {
                  const req = request(`${url}/socket`, {
                    ca,
                    headers: {
                      connection: "Upgrade",
                      upgrade: "websocket",
                      "sec-websocket-version": "13",
                      "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
                    },
                  });
                  req.on("upgrade", (response, socket) => {
                    try {
                      expect(response.statusCode).toBe(101);
                      expect(websocketProtocol).toBe("https");
                      let received = Buffer.alloc(0);
                      socket.on("data", (chunk: Buffer) => {
                        received = Buffer.concat([received, chunk]);
                        if (received.length < 7) {
                          return;
                        }
                        try {
                          expect(received.subarray(0, 7)).toEqual(
                            Buffer.from([0x81, 5, 104, 101, 108, 108, 111]),
                          );
                          socket.destroy();
                          resolve();
                        } catch (error) {
                          socket.destroy();
                          reject(error);
                        }
                      });
                      socket.on("error", reject);
                      socket.write(Buffer.from([0x81, 0x85, 1, 2, 3, 4, 105, 103, 111, 104, 110]));
                    } catch (error) {
                      socket.destroy();
                      reject(error);
                    }
                  });
                  req.on("response", (response) =>
                    reject(new Error(`Unexpected status: ${response.statusCode}`)),
                  );
                  req.on("error", reject);
                  req.end();
                }),
            );
          }),
        ),
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("fails startup for missing or invalid TLS credentials", async () => {
    const directory = await mkdtemp(join(tmpdir(), "efkit-tls-invalid-"));
    try {
      const keyFile = join(directory, "missing.key");
      const certFile = join(directory, "invalid.crt");
      await writeFile(certFile, "not a certificate");
      for (const tls of [
        { keyFile, certFile },
        { keyFile: certFile, certFile },
        { keyFile: "", certFile },
      ]) {
        await expect(
          Effect.runPromise(Effect.scoped(Layer.build(layer({ port: 0, tls })))),
        ).rejects.toMatchObject({ _tag: "ServeError" });
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
