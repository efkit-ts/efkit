import type { Client, ServiceError } from "@grpc/grpc-js";
import { credentials, loadPackageDefinition } from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, writeFileSync } from "node:fs";
import { Agent, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import type { Cell, Input } from "./workload.js";
import { eventBatches } from "./event-batch.js";
import { workload } from "./workload.js";

type Lane = { call: () => Promise<void>; close: () => void; auditHttp?: () => Promise<void> };
type Callback = (error: ServiceError | null, result: Input) => void;
type DispatchClient = Client & {
  invoke(input: Input, options: { deadline: number }, callback: Callback): void;
};
const expectedJson = JSON.stringify(workload.reply);

function isDispatchClient(client: Client): client is DispatchClient {
  return "invoke" in client && typeof client.invoke === "function";
}

function http(port: number, parse: boolean, target = workload.httpTarget): Lane {
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const headersFor = (body: string | undefined) =>
    body
      ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) }
      : undefined;
  const body = parse ? workload.httpBody : undefined;
  const headers = headersFor(body);
  const post = (path: string, payload: string | undefined, requestHeaders: typeof headers) =>
    new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
      const req = request(
        {
          host: workload.host,
          port,
          path,
          method: "POST",
          agent,
          headers: requestHeaders,
        },
        (res) => {
          let response = "";
          res.setEncoding("utf8").on("data", (chunk: string) => {
            response += chunk;
          });
          res.once("error", reject);
          res.once("end", () => resolve({ status: res.statusCode, body: response }));
        },
      );
      req.once("error", reject);
      req.setTimeout(5000, () => req.destroy(new Error("HTTP reply timed out")));
      req.end(payload);
    });
  return {
    async call() {
      const response = await post(target, body, headers);
      assert.deepEqual(response, { status: 200, body: expectedJson });
    },
    async auditHttp() {
      await Promise.all(
        [workload.path.toUpperCase(), `${workload.path}/`].map(async (path) => {
          assert.equal(
            (await post(path, body, headers)).status,
            404,
            `Unexpected match for ${path}`,
          );
        }),
      );
      if (parse) {
        const oversized = JSON.stringify({ value: "x".repeat(workload.httpBodyLimit) });
        assert.equal((await post(workload.httpTarget, "{", headersFor("{"))).status, 400);
        assert.equal(
          (await post(workload.httpTarget, oversized, headersFor(oversized))).status,
          413,
        );
      }
    },
    close: () => agent.destroy(),
  };
}

async function websocket(port: number, frame = workload.frame): Promise<Lane> {
  const socket = new WebSocket(`ws://${workload.host}:${port}${workload.path}`, {
    perMessageDeflate: false,
    handshakeTimeout: 5000,
  });
  await once(socket, "open");
  return {
    async call() {
      const signal = AbortSignal.timeout(5000);
      const received = once(socket, "message", { signal });
      socket.send(frame);
      const [data] = await received;
      assert.equal(String(data), expectedJson);
    },
    close: () => socket.terminate(),
  };
}

function grpc(port: number, rpc?: string, protoText?: string): Lane {
  const proto =
    protoText === undefined
      ? workload.proto
      : join(mkdtempSync(join(tmpdir(), "bench-proto-")), "batch.proto");
  if (protoText !== undefined) {
    writeFileSync(proto, protoText);
  }
  const { benchmark } = loadPackageDefinition(loadSync(proto));
  assert(benchmark && typeof benchmark === "object" && "Dispatch" in benchmark);
  const { Dispatch } = benchmark;
  assert(typeof Dispatch === "function");
  const client = new Dispatch(`${workload.host}:${port}`, credentials.createInsecure());
  if (rpc === undefined) {
    assert(isDispatchClient(client));
  }
  const invoke = rpc ?? "invoke";
  const method = (
    client as unknown as Record<
      string,
      (input: Input, options: { deadline: number }, callback: Callback) => void
    >
  )[invoke];
  assert(typeof method === "function", `Missing gRPC method ${invoke}`);
  return {
    call: () =>
      new Promise((resolve, reject) => {
        method.call(client, workload.input, { deadline: Date.now() + 5000 }, (error, result) => {
          if (error) {
            reject(error);
          } else if (result.value === workload.reply.value) {
            resolve();
          } else {
            reject(new Error(`Unexpected gRPC response: ${JSON.stringify(result)}`));
          }
        });
      }),
    close: () => client.close(),
  };
}

export async function connect(cell: Cell, port: number): Promise<Lane> {
  if (cell.events) {
    const { mid, key } = eventBatches.names(cell.events, cell.transport);
    switch (cell.transport) {
      case "HTTP":
        return http(port, false, `${key(mid)}?trial=${workload.query.trial}`);
      case "WebSocket":
        return websocket(port, workload.frameFor(key(mid)));
      case "gRPC":
        return grpc(port, `M${mid}`, workload.protoText(cell.events.count));
      case "Messaging":
        throw new Error("Mock messaging does not use a socket");
    }
  }
  switch (cell.transport) {
    case "HTTP":
      return http(port, cell.profile !== "Bare");
    case "WebSocket":
      return websocket(port);
    case "gRPC":
      return grpc(port);
    case "Messaging":
      throw new Error("Mock messaging does not use a socket");
  }
}
