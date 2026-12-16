import type { AddressInfo } from "node:net";
import { createServer as createHttp } from "node:http";
import { connect, createServer } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { proxyUpgrade } from "../src/lib/proxy-upgrade.js";

const closers: Array<() => void> = [];
afterEach(() => closers.splice(0).forEach((close) => close()));

/** A worker that accepts any upgrade and echoes the bytes it receives, upper-cased. */
async function worker() {
  const seen: string[] = [];
  const server = createServer((socket) => {
    let handshake = false;
    socket.on("data", (chunk) => {
      if (!handshake) {
        handshake = true;
        seen.push(chunk.toString().split("\r\n\r\n")[0]!);
        socket.write("HTTP/1.1 101 Switching Protocols\r\nupgrade: test\r\n\r\n");
        return;
      }
      socket.write(chunk.toString().toUpperCase());
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closers.push(() => server.close());
  return { port: (server.address() as AddressInfo).port, seen };
}

describe("proxyUpgrade", () => {
  it("replays the handshake to the worker and relays frames both ways", async () => {
    const upstream = await worker();
    const front = createHttp();
    front.on("upgrade", (incoming, socket, head) =>
      proxyUpgrade(upstream.port, incoming, socket, head),
    );
    await new Promise<void>((resolve) => front.listen(0, "127.0.0.1", resolve));
    closers.push(
      () => front.close(),
      () => front.closeAllConnections(),
    );

    const client = connect((front.address() as AddressInfo).port, "127.0.0.1");
    closers.push(() => client.destroy());
    client.write(
      "GET /live?room=1 HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: test\r\n\r\n",
    );
    const received: string[] = [];
    client.on("data", (chunk) => received.push(chunk.toString()));
    const until = async (done: () => boolean) => {
      for (let tries = 0; !done() && tries < 100; tries += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    };
    await until(() => received.join("").includes("101"));
    expect(received.join("")).toContain("101 Switching Protocols");
    client.write("ping");
    await until(() => received.join("").includes("PING"));
    expect(received.join("")).toContain("PING");
    expect(upstream.seen[0]).toContain("GET /live?room=1 HTTP/1.1");
    expect(upstream.seen[0]).toContain("Upgrade: test");
  });
});
