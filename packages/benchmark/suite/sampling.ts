import assert from "node:assert/strict";

export type Sample = {
  operations: number;
  opsPerSecond: number;
  medianMs: number;
  p99Ms: number;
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
  return {
    operations,
    opsPerSecond: (operations * 1000) / elapsed,
    medianMs: latencies[Math.ceil(operations * 0.5) - 1]!,
    p99Ms: latencies[Math.ceil(operations * 0.99) - 1]!,
  };
}

export const sampling = { lanes: 8, rounds: 3, warmupMs: 500, measureMs: 1000, measure };
