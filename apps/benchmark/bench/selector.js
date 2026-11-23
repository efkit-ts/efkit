import { parseEventPattern, patternGroup } from "@effex/events";
/**
 * Selector microbenchmark (transport plan item 1). Times the selector's two
 * tiers in isolation — the exact `Map.get` and the segment-trie pattern walk —
 * with warmed medians and operation counts. Run with `pnpm bench:selector`.
 */
const counts = [1, 32, 512, 2048];
const inner = 1_000;
const outer = 200;
const warmup = 50;
const ns = (ops, seconds) => (seconds * 1e9) / ops;
function timed(select) {
    for (let i = 0; i < warmup; i += 1) {
        select();
    }
    const samples = [];
    for (let i = 0; i < outer; i += 1) {
        const started = performance.now();
        for (let j = 0; j < inner; j += 1) {
            select();
        }
        samples.push(performance.now() - started);
    }
    samples.sort((a, b) => a - b);
    const median = samples[Math.floor(samples.length / 2)];
    return ns(inner, median / 1000);
}
/** Distinct pattern shapes: static head + param + static tail, so no two are ambiguous. */
const patternFor = (index) => `room${index}.{id}.join`;
const keyFor = (index) => `room${index}.42.join`;
function benchMap(count) {
    const map = new Map();
    for (let i = 0; i < count; i += 1) {
        map.set(`evt${i}`, i);
    }
    const hitKey = `evt${Math.floor(count / 2)}`;
    const missKey = `evt${count}.missing`;
    return {
        hit: timed(() => map.get(hitKey)),
        miss: timed(() => map.get(missKey)),
    };
}
function benchTrie(count) {
    const candidates = Array.from({ length: count }, (_, i) => ({
        pattern: parseEventPattern(patternFor(i)),
        value: i,
    }));
    const group = patternGroup(candidates);
    const hitKey = keyFor(Math.floor(count / 2));
    const missKey = `room${count}.42.leave`;
    return {
        hit: timed(() => group.select(hitKey)),
        miss: timed(() => group.select(missKey)),
    };
}
console.log("selector microbenchmark — warmed medians (ns/op), inner=%d outer=%d", inner, outer);
console.log("%-8s %-12s %10s %10s", "count", "tier", "hit", "miss");
for (const count of counts) {
    const map = benchMap(count);
    console.log("%-8d %-12s %10.1f %10.1f", count, "map", map.hit, map.miss);
    const trie = benchTrie(count);
    console.log("%-8d %-12s %10.1f %10.1f%s", count, "trie", trie.hit, trie.miss, count === 512
        ? `  (budgets: hit ≤ 200 ns ${trie.hit <= 200 ? "OK" : "MISS"}, miss ≤ 100 ns ${trie.miss <= 100 ? "OK" : "MISS"})`
        : "");
    // Params correctness spot-check alongside timing.
    const hit = patternGroup(candidates).select(keyFor(count - 1));
    if (hit === undefined || hit.params.id !== "42") {
        throw new Error(`param capture broken at count ${count}`);
    }
}
