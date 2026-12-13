/**
 * Warmed-median timing for component benches: the same measurement shape as
 * apps/benchmark's microbenches (warmup, fixed inner ops, per-outer samples,
 * median). Numbers are synthetic per-op costs on this machine.
 */
export function reportMedianNs(
  name: string,
  operation: () => unknown,
  inner = 1000,
  outer = 50,
): number {
  for (let warm = 0; warm < Math.min(inner, 10_000); warm += 1) {
    operation();
  }
  const samples: number[] = [];
  for (let index = 0; index < outer; index += 1) {
    const started = process.hrtime.bigint();
    for (let op = 0; op < inner; op += 1) {
      operation();
    }
    samples.push(Number(process.hrtime.bigint() - started) / inner);
  }
  samples.sort((left, right) => left - right);
  const median = samples[Math.floor(outer / 2)]!;
  process.stderr.write(`${name}: ${median.toFixed(0)} ns/op (n=${inner}x${outer})\n`);
  return median;
}
