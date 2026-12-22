// Test setup for the Bun projects of vitest.config.ts: exposes a forced collection as `gc()`, as
// Node's `--expose-gc` does, so memory-retention tests run on Bun.
declare const Bun: { gc(force: boolean): void };

globalThis.gc ??= () => Bun.gc(true);
