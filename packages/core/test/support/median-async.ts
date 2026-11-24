/**
 * Warmed-median timing for the promise-returning operations in component
 * benches (containers, dispatched Effects). Numbers are synthetic per-op
 * costs on this machine.
 */
export async function reportMedianAsyncNs(
  name: string,
  operation: () => Promise<unknown>,
  inner = 200,
  outer = 30,
): Promise<number> {
  for (let warm = 0; warm < Math.min(inner, 200); warm += 1) {
    await operation();
  }
  const samples: number[] = [];
  for (let index = 0; index < outer; index += 1) {
    const started = process.hrtime.bigint();
    for (let op = 0; op < inner; op += 1) {
      await operation();
    }
    samples.push(Number(process.hrtime.bigint() - started) / inner);
  }
  samples.sort((left, right) => left - right);
  const median = samples[Math.floor(outer / 2)]!;
  process.stderr.write(`${name}: ${median.toFixed(0)} ns/op (n=${inner}x${outer})\n`);
  return median;
}
