import type { AddressInfo } from "node:net";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import type { Sample } from "./sampling.js";
import type { Application, Cell, DiWork, Work } from "./workload.js";
import { busyCpuMicros } from "./cpu.js";
import { eventBatches } from "./event-batch.js";
import { sampling } from "./sampling.js";
import { workload } from "./workload.js";

export type WorkerMessage =
  | { port: number }
  | { verified: true }
  | { sample: Sample }
  | { cpuMicros: number }
  | { operations: number };

async function unusedPort() {
  const socket = createServer().listen(0, workload.host);
  await once(socket, "listening");
  const port = (socket.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) => {
    socket.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

async function starter(
  cell: Cell,
): Promise<(cell: Cell, work: never, port?: number) => Promise<Application>> {
  if (cell.di) {
    return cell.stack === "Efkit/uWS"
      ? (await import("./di-efkit.js")).startEfkitDI
      : (await import("./di-nest.js")).startNestDI;
  }
  return cell.stack === "Efkit/uWS"
    ? (await import("./efkit.js")).startEfkit
    : (await import("./nest.js")).startNest;
}

async function runWorker() {
  const cell = JSON.parse(process.argv[2]!) as Cell;
  const verify = process.argv[3] === "--verify";
  const send = (message: WorkerMessage) => process.send!(message);
  const work = workload.prepare(cell);
  const port = cell.transport === "gRPC" ? await unusedPort() : undefined;
  const start = await starter(cell);
  const app = await start(cell, work as Work | DiWork as never, port);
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
      const profileLoadMs = Number(process.env.PROFILE_LOAD_MS ?? 0);
      if (verify && profileLoadMs > 0) {
        // Profiled in-process load (mock cells): loop delivery inside the
        // worker so the attached CPU profiler sees only server work.
        const started = performance.now();
        let operations = 0;
        while (performance.now() - started < profileLoadMs) {
          await deliver(record);
          operations += 1;
        }
        send({ operations });
      } else {
        const cpuStart = process.cpuUsage();
        const sample = verify
          ? undefined
          : await sampling.measure(Array.from({ length: sampling.lanes }, () => call));
        send(
          sample
            ? {
                sample: { ...sample, cpuPerOpMicros: busyCpuMicros(cpuStart) / sample.operations },
              }
            : { verified: true },
        );
      }
    } else {
      assert(app.port);
      const control = async (expected: string) => {
        const [message] = await once(process, "message");
        assert.equal(message, expected);
      };
      send({ port: app.port });
      await control("audit");
      work.finishAudit();
      work.contextAudit.start();
      send({ verified: true });
      await control("context-audit");
      work.contextAudit.finish();
      send({ verified: true });
      if (!verify) {
        // The parent delimits the timed window; busy CPU over that window is
        // this server process's cost per operation (item 2a).
        await control("measure-start");
        const cpuStart = process.cpuUsage();
        await control("measure-end");
        send({ cpuMicros: busyCpuMicros(cpuStart) });
      }
      await control("stop");
    }
  } finally {
    await app.close();
  }
}

try {
  await runWorker();
} finally {
  if (process.connected) {
    process.disconnect?.();
  }
}
