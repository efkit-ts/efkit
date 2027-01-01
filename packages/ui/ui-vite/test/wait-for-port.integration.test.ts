import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { waitForPort } from "../src/lib/wait-for-port.js";

const servers: Array<ReturnType<typeof createServer>> = [];

const listen = async (status: () => number) => {
  const server = createServer((_incoming, outgoing) => {
    outgoing.writeHead(status()).end();
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
};

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
});

describe("waitForPort", () => {
  it("waits until the application stops answering 503", async () => {
    let probes = 0;
    const port = await listen(() => (++probes < 3 ? 503 : 404));

    await waitForPort(port, () => true);

    expect(probes).toBe(3);
  });

  it("rejects when the application never serves", async () => {
    const port = await listen(() => 503);

    await expect(waitForPort(port, () => true, 200)).rejects.toThrow(
      `The Efkit application did not serve on port ${port}`,
    );
  });
});
