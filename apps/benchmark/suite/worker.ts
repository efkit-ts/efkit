import assert from "node:assert/strict";
import { once } from "node:events";
import type { Sample } from "./sampling.js";
import type { Application, Cell, Work } from "./workload.js";
import { busyCpuMicros } from "./cpu.js";
import { workload } from "./workload.js";

export type WorkerMessage =
  | { port: number }
  | { verified: true }
  | { sample: Sample }
  | { cpuMicros: number };

async function starter(cell: Cell): Promise<(cell: Cell, work: Work) => Promise<Application>> {
  if (cell.stack === "Efkit/uWS" || cell.stack === "Efkit/Bun") {
    return (await import("./efkit.js")).startEfkit;
  }
  if (cell.stack === "Nest/Fastify") {
    return (await import("./nest.js")).startNest;
  }
  return (await import("./hono.js")).startHono;
}

async function runWorker() {
  const cell = JSON.parse(process.argv[2]!) as Cell;
  const verify = process.argv[3] === "--verify";
  const send = (message: WorkerMessage) => process.send!(message);
  const work = workload.prepare(cell);
  const start = await starter(cell);
  const app = await start(cell, work);
  try {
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
      // this server process's cost per operation.
      await control("measure-start");
      const cpuStart = process.cpuUsage();
      await control("measure-end");
      send({ cpuMicros: busyCpuMicros(cpuStart) });
    }
    await control("stop");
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
