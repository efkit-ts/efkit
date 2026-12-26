import assert from "node:assert/strict";
import { Agent, request } from "node:http";
import type { Cell } from "./workload.js";
import { eventBatches } from "./event-batch.js";
import { workload } from "./workload.js";

type Lane = { call: () => Promise<void>; close: () => void; auditHttp?: () => Promise<void> };
type HttpResult = { status: number | undefined; body: string };

const expectedJson = JSON.stringify(workload.reply);

function headersFor(body: string | undefined) {
  return body
    ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) }
    : undefined;
}

function nodeHttp(port: number, parse: boolean, target = workload.httpTarget): Lane {
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const body = parse ? workload.httpBody : undefined;
  const headers = headersFor(body);
  const post = (path: string, payload: string | undefined, requestHeaders: typeof headers) =>
    new Promise<HttpResult>((resolve, reject) => {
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

function bunHttp(port: number, parse: boolean, target = workload.httpTarget): Lane {
  const body = parse ? workload.httpBody : undefined;
  const post = async (path: string, payload: string | undefined): Promise<HttpResult> => {
    const init: RequestInit = {
      method: "POST",
      signal: AbortSignal.timeout(5000),
    };
    if (payload !== undefined) {
      init.headers = { "content-type": "application/json" };
      init.body = payload;
    }
    const response = await fetch(`http://${workload.host}:${port}${path}`, init);
    return { status: response.status, body: await response.text() };
  };
  return {
    async call() {
      const response = await post(target, body);
      assert.deepEqual(response, { status: 200, body: expectedJson });
    },
    async auditHttp() {
      await Promise.all(
        [workload.path.toUpperCase(), `${workload.path}/`].map(async (path) => {
          assert.equal((await post(path, body)).status, 404, `Unexpected match for ${path}`);
        }),
      );
      if (parse) {
        const oversized = JSON.stringify({ value: "x".repeat(workload.httpBodyLimit) });
        assert.equal((await post(workload.httpTarget, "{")).status, 400);
        assert.equal((await post(workload.httpTarget, oversized)).status, 413);
      }
    },
    close: () => {},
  };
}

export async function connect(cell: Cell, port: number): Promise<Lane> {
  const http = "bun" in process.versions ? bunHttp : nodeHttp;
  if (cell.events) {
    const { mid, key } = eventBatches.names(cell.events);
    return http(port, false, `${key(mid)}?trial=${workload.query.trial}`);
  }
  return http(port, cell.profile !== "Bare");
}
