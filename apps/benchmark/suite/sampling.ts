import assert from "node:assert/strict";

export type Sample = {
  operations: number;
  opsPerSecond: number;
  medianMs: number;
  p99Ms: number;
  /** Server-process busy CPU per completed operation, microseconds. */
  cpuPerOpMicros: number;
};

async function window(calls: readonly (() => Promise<void>)[], duration: number, timed: boolean) {
  const started = performance.now();
  const end = started + duration;
  const latencies: number[] = [];
  await Promise.all(
    calls.map(async (call) => {
      let before = performance.now();
      while (before < end) {
        await call();
        const after = performance.now();
        if (timed) {
          latencies.push(after - before);
        }
        before = after;
      }
    }),
  );
  return { elapsed: performance.now() - started, latencies };
}

async function measure(calls: readonly (() => Promise<void>)[]): Promise<Sample> {
  await window(calls, sampling.warmupMs, false);
  const { elapsed, latencies } = await window(calls, sampling.measureMs, true);
  const operations = latencies.length;
  assert(operations > 0);
  latencies.sort((a, b) => a - b);
  const sample = {
    operations,
    opsPerSecond: (operations * 1000) / elapsed,
    medianMs: latencies[Math.ceil(operations * 0.5) - 1]!,
    p99Ms: latencies[Math.ceil(operations * 0.99) - 1]!,
    cpuPerOpMicros: 0,
  };
  return sample;
}

const setting = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

export const sampling = {
  lanes: setting("BENCH_LANES", 8),
  rounds: setting("BENCH_ROUNDS", 3),
  warmupMs: setting("BENCH_WARMUP_MS", 500),
  measureMs: setting("BENCH_MEASURE_MS", 1000),
  measure,
};
