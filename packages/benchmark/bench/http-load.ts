import { createHistogram, performance } from "node:perf_hooks";
import { once } from "node:events";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { ComparisonHttpClient } from "./fixtures/http-client.js";

const connections = 32;
const body = JSON.stringify({ name: "Ada", count: 42 });
const post = { method: "POST", headers: { "content-type": "application/json" }, body };

async function load(url: string, path: string) {
  using resources = new DisposableStack();
  const clients = Array.from({ length: connections }, () =>
    resources.use(new ComparisonHttpClient(url)),
  );
  const run = async (ms: number) => {
    const histogram = createHistogram();
    const start = performance.now();
    await Promise.all(
      clients.map(async (client) => {
        do {
          const sent = performance.now();
          const text = await client.request(path, path === "/health" ? undefined : post);
          if (text !== (path === "/health" ? "ok" : body)) {
            throw new Error(`Unexpected ${path} response: ${text}`);
          }
          histogram.record(Math.max(1, Math.round((performance.now() - sent) * 1000)));
        } while (performance.now() - start < ms);
      }),
    );
    return {
      count: histogram.count,
      rps: Math.round((histogram.count * 1000) / (performance.now() - start)),
      p50us: histogram.percentile(50),
      p95us: histogram.percentile(95),
      p99us: histogram.percentile(99),
    };
  };
  const warmup = await run(500);
  const port = parentPort!;
  const go = once(port, "message");
  port.postMessage("ready");
  await go;
  port.postMessage({ ...(await run(1500)), warmupCount: warmup.count });
}

type Sample = {
  count: number;
  warmupCount: number;
  rps: number;
  p50us: number;
  p95us: number;
  p99us: number;
};
function sample(url: string, path: string) {
  return new Promise<Sample & { serverThreadCpuUsPerRequest: number }>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { url, path } });
    let cpu: NodeJS.CpuUsage | undefined;
    let result: (Sample & { serverThreadCpuUsPerRequest: number }) | undefined;
    worker.on("message", (message: Sample | "ready") => {
      if (message === "ready") {
        cpu = process.threadCpuUsage();
        worker.postMessage("go");
      } else {
        const usage = process.threadCpuUsage(cpu);
        result = {
          ...message,
          serverThreadCpuUsPerRequest: (usage.user + usage.system) / message.count,
        };
      }
    });
    worker.once("error", reject);
    worker.once("exit", (code) => {
      if (code === 0 && result) {
        resolve(result);
      } else {
        reject(new Error(`HTTP load generator exited without a completed sample (code ${code})`));
      }
    });
  });
}

async function compare() {
  process.env.EFFEX_TRACE_TIMING = "0";
  const { createEffexComparison } = await import("./fixtures/effex-comparison.js");
  const { createNestComparison } = await import("./fixtures/nestjs-comparison.js");
  for (const matched of [false, true]) {
    await using resources = new AsyncDisposableStack();
    const stacks = [
      ["Effex/uWS", await createEffexComparison(resources, matched)],
      ["NestJS/Fastify", await createNestComparison(resources, matched)],
      ["NestJS/Express", await createNestComparison(resources, matched, "express")],
    ] as const;
    for (const path of ["/health", "/payload"]) {
      for (let round = 0; round < stacks.length; round++) {
        for (const [stack, fixture] of [...stacks.slice(round), ...stacks.slice(0, round)]) {
          const before = fixture.middleware();
          const result = await sample(fixture.url, path);
          const after = fixture.middleware();
          if (
            after.active !== 0 ||
            after.before !== after.after ||
            after.after !== after.released ||
            after.before - before.before !== (matched ? result.warmupCount + result.count : 0)
          ) {
            throw new Error(`Middleware did not complete for ${stack}`);
          }
          console.log(
            JSON.stringify({ stack, path, matched, round: round + 1, connections, ...result }),
          );
        }
      }
    }
  }
}

if (isMainThread) {
  await compare();
} else {
  const { url, path } = workerData as { url: string; path: string };
  await load(url, path);
}
