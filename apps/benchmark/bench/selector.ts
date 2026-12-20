import { parseEventPattern, patternGroup } from "@efkit/events";

/**
 * Selector microbenchmark. Times the selector's two
 * tiers in isolation — the exact `Map.get` and the segment-trie pattern walk —
 * with warmed medians and operation counts. Run with `pnpm bench:selector`.
 */

const counts = [1, 32, 512, 2048] as const;
const inner = 1_000;
const outer = 200;
const warmup = 50;

const pad = (value: string, width: number) => value.padEnd(width, " ");
const fixed = (nsPerOp: number) => nsPerOp.toFixed(1);

function timed(select: () => void): number {
  for (let i = 0; i < warmup; i += 1) {
    select();
  }
  const samples: number[] = [];
  for (let i = 0; i < outer; i += 1) {
    const started = performance.now();
    for (let j = 0; j < inner; j += 1) {
      select();
    }
    samples.push(performance.now() - started);
  }
  samples.sort((a, b) => a - b);
  const medianMs = samples[Math.floor(samples.length / 2)]!;
  return (medianMs * 1e6) / inner;
}

/** Distinct pattern shapes: static head + param + static tail — never ambiguous. */
const patternFor = (index: number) => `room${index}.{id}.join`;
const keyFor = (index: number) => `room${index}.42.join`;

function benchMap(count: number) {
  const map = new Map<string, number>();
  for (let i = 0; i < count; i += 1) {
    map.set(`evt${i}`, i);
  }
  const hitKey = `evt${Math.floor(count / 2)}`;
  const missKey = `evt${count}.missing`;
  return { hit: timed(() => map.get(hitKey)), miss: timed(() => map.get(missKey)) };
}

function benchTrie(count: number) {
  const candidates = Array.from({ length: count }, (_, i) => ({
    pattern: parseEventPattern(patternFor(i)),
    value: i,
  }));
  const group = patternGroup(candidates);
  const hitKey = keyFor(Math.floor(count / 2));
  const missKey = `room${count}.42.leave`;
  const timings = {
    hit: timed(() => group.select(hitKey)),
    miss: timed(() => group.select(missKey)),
  };
  // Param correctness spot-check alongside timing.
  const spot = group.select(keyFor(count - 1));
  if (spot?.params.id !== "42") {
    throw new Error(`param capture broken at count ${count}`);
  }
  return timings;
}

const widths = [8, 10, 12];
const row = (cells: readonly string[]) => cells.map((c, i) => pad(c, widths[i] ?? 12)).join("");
const verdict = (nanoseconds: number, budget: number) => (nanoseconds <= budget ? "OK" : "MISS");

console.log(`selector microbenchmark — warmed medians, ns/op (inner=${inner} outer=${outer})`);
console.log(row(["count", "tier", "hit", "miss"]));
for (const count of counts) {
  const map = benchMap(count);
  console.log(row([String(count), "map", fixed(map.hit), fixed(map.miss)]));
  const trie = benchTrie(count);
  const budget =
    count === 512
      ? `  budgets: hit<=200 ${verdict(trie.hit, 200)}  miss<=100 ${verdict(trie.miss, 100)}`
      : "";
  console.log(row([String(count), "trie", fixed(trie.hit), fixed(trie.miss)]) + budget);
}
