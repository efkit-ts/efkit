import type { ModuleContext } from "@efkit/core";
import type { Socket } from "node:net";
import { createApplication } from "@efkit/app";
import { UseClient } from "@efkit/client";
import { Module, createToken } from "@efkit/core";
import { Effect, Fiber } from "effect";
import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import type { Mailer } from "../src/index.js";
import { smtpMailer } from "../src/index.js";

describe("SMTP delivery", () => {
  it("reports actual accepted and rejected recipients", async () => {
    const messages: string[] = [];
    const server = createServer((socket) => {
      socket.setEncoding("utf8");
      socket.write("220 localhost ESMTP\r\n");
      let buffer = "";
      let data: string[] | undefined;
      socket.on("data", (chunk: string) => {
        buffer += chunk;
        let end: number;
        while ((end = buffer.indexOf("\r\n")) !== -1) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (data) {
            if (line === ".") {
              messages.push(data.join("\n"));
              data = undefined;
              socket.write("250 queued\r\n");
            } else {
              data.push(line);
            }
          } else if (line.startsWith("EHLO")) {
            socket.write("250-localhost\r\n250 SIZE 100000\r\n");
          } else if (line.startsWith("RCPT TO:") && line.includes("reject@example.test")) {
            socket.write("550 recipient rejected\r\n");
          } else if (line === "DATA") {
            data = [];
            socket.write("354 continue\r\n");
          } else if (line === "QUIT") {
            socket.end("221 bye\r\n");
          } else {
            socket.write("250 ok\r\n");
          }
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Missing SMTP address");
      }
      const Mail = createToken<Mailer>("smtp-integration");
      @Module()
      @UseClient({
        token: Mail,
        adapter: smtpMailer({
          transport: { host: "127.0.0.1", port: address.port, ignoreTLS: true, pool: true },
          defaults: { from: "sender@example.test" },
        }),
      })
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return Effect.gen(function* () {
            const result = yield* module
              .get(Mail)
              .draft({ subject: "Hello", body: "<b>hello</b>" })
              .send({ to: "ok@example.test", cc: "reject@example.test" });
            expect(result).toEqual({
              accepted: ["ok@example.test"],
              rejected: ["reject@example.test"],
            });
          });
        }
      }
      await Effect.runPromise(createApplication(Root));
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain("<b>hello</b>");
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it.each([false, true])("interrupts a pending send with pool=%s", async (pool) => {
    let socket: Socket | undefined;
    let connected!: () => void;
    let disconnected!: () => void;
    const connection = new Promise<void>((resolve) => {
      connected = resolve;
    });
    const disconnection = new Promise<void>((resolve) => {
      disconnected = resolve;
    });
    const server = createServer((client) => {
      socket = client;
      client.on("close", disconnected);
      connected();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Missing SMTP address");
      }
      const Mail = createToken<Mailer>("smtp-interruption");
      @Module()
      @UseClient({
        token: Mail,
        adapter: smtpMailer({
          transport: { host: "127.0.0.1", port: address.port, ignoreTLS: true, pool },
          defaults: { from: "sender@example.test" },
        }),
      })
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return Effect.gen(function* () {
            const fiber = yield* Effect.forkChild(
              module.get(Mail).draft({ subject: "Hello", body: "hello" }).send({
                to: "ok@example.test",
              }),
            );
            yield* Effect.promise(() => connection);
            yield* Fiber.interrupt(fiber);
            yield* Effect.promise(() => disconnection);
          });
        }
      }
      await Effect.runPromise(createApplication(Root));
      expect(socket?.destroyed).toBe(true);
    } finally {
      socket?.destroy();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
