import type { AddressInfo } from "node:net";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import type { Sample } from "./sampling.js";
import type { Cell } from "./workload.js";
import { eventBatches } from "./event-batch.js";
import { sampling } from "./sampling.js";
import { workload } from "./workload.js";

export type WorkerMessage = { port: number } | { verified: true } | { sample: Sample };

async function unusedPort() {
  const socket = createServer().listen(0, workload.host);
  await once(socket, "listening");
  const port = (socket.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) => {
    socket.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

async function runWorker() {
  const cell = JSON.parse(process.argv[2]!) as Cell;
  const verify = process.argv[3] === "--verify";
  const send = (message: WorkerMessage) => process.send!(message);
  const work = workload.prepare(cell);
  const port = cell.transport === "gRPC" ? await unusedPort() : undefined;
  const start =
    cell.stack === "Effex/uWS"
      ? (await import("./effex.js")).startEffex
      : (await import("./nest.js")).startNest;
  const app = await start(cell, work, port);
  try {
    if (app.deliver) {
      const deliver = app.deliver;
      const batchKey = cell.events ? eventBatches.names(cell.events, cell.transport) : undefined;
      const record = batchKey ? workload.recordFor(batchKey.key(batchKey.mid)) : workload.record;
      await deliver(record);
      work.finishAudit();
      work.contextAudit.start();
      await Promise.all([deliver(record), deliver(record)]);
      work.contextAudit.finish();
      const call = () => deliver(record);
      const sample = verify
        ? undefined
        : await sampling.measure(Array.from({ length: sampling.lanes }, () => call));
      send(sample ? { sample } : { verified: true });
    } else {
      assert(app.port);
      const audit = once(process, "message");
      send({ port: app.port });
      assert.equal((await audit)[0], "audit");
      work.finishAudit();
      work.contextAudit.start();
      const checked = once(process, "message");
      send({ verified: true });
      assert.equal((await checked)[0], "context-audit");
      work.contextAudit.finish();
      const stop = once(process, "message");
      send({ verified: true });
      assert.equal((await stop)[0], "stop");
    }
  } finally {
    await app.close();
  }
}

try {
  await runWorker();
} finally {
  if (process.connected) {
    process.disconnect();
  }
}
