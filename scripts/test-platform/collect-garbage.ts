import { currentPlatform, type TestPlatform } from "./platform.js";

/**
 * Runs a full garbage collection, for tests that prove an application releases what it no longer
 * needs. Node enables `gc` at runtime, so no `--expose-gc` flag is needed.
 */
export async function collectGarbage(platform: TestPlatform = currentPlatform): Promise<void> {
  if (platform === "bun") {
    (globalThis as unknown as { Bun: { gc(force: boolean): void } }).Bun.gc(true);
    return;
  }
  const { setFlagsFromString } = await import("node:v8");
  const { runInNewContext } = await import("node:vm");
  setFlagsFromString("--expose-gc");
  (runInNewContext("gc") as () => void)();
}
