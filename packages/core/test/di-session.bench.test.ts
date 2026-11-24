import { Effect } from "effect";
import { beforeAll, describe, expect, it } from "vitest";
import type { RuntimeServices } from "../src/contracts.js";
import { DIContainer, Module, UseLayer, UseModule, createToken } from "../src/index.js";
import { reportMedianAsyncNs } from "./support/median-async.js";
import { reportMedianNs } from "./support/median.js";
import { openRuntime } from "./support/open-runtime.js";

/**
 * Synthetic component numbers for the DI session: per-operation resolution
 * costs on this machine, never application throughput. Skipped during
 * normal `pnpm test` runs; run with `pnpm bench:di` (BENCH_SEAMS=1).
 */

const enabled = process.env.BENCH_SEAMS === "1";
const tokens = Array.from({ length: 128 }, (_, index) =>
  createToken<number>(`di-bench/host:${index}`),
);
const owned = createToken<number>("di-bench/owned");
const dynamic = createToken<number>("di-bench/dynamic");

@Module()
class Feature {}

let services: RuntimeServices | undefined;
let host: DIContainer | undefined;

beforeAll(async () => {
  if (!enabled) {
    return;
  }
  @Module()
  class Root {}
  UseLayer(owned, 1)(Feature);
  for (const [index, token] of tokens.entries()) {
    UseLayer(token, index)(Root);
  }
  UseModule(Feature)(Root);
  services = await openRuntime(Root);
  host = services.get(DIContainer);
  // Warm the memoized success Effect for `dynamic`.
  await Effect.runPromise(host.register({ token: dynamic, useValue: 1 }));
  await Effect.runPromise(host.resolve(dynamic));
});

describe.skipIf(!enabled)("DI session bench", () => {
  it("measures resolve, memoize and invalidate seams", async () => {
    const baseline = reportMedianNs("baseline Effect.succeed(1)", () => Effect.succeed(1));
    const hostGet = reportMedianNs("host committed get", () => {
      services!.get(tokens[17]!);
    });
    const ownedGet = reportMedianNs("owned getFor", () => {
      services!.getFor(Feature, owned);
    });
    const runPromisePace = await reportMedianAsyncNs("baseline Effect.runPromise(succeed(1))", () =>
      Effect.runPromise(Effect.succeed(1)),
    );
    let memoized = 0;
    const memo = await reportMedianAsyncNs("container memoized resolve", async () => {
      memoized = await Effect.runPromise(host!.resolve(dynamic as never));
      return memoized;
    });
    let value = 1;
    const rebuild = await reportMedianAsyncNs(
      "replace registration + view rebuild",
      async () => {
        value = (value % 7) + 1;
        await Effect.runPromise(host!.register({ token: dynamic, useValue: value, replace: true }));
        const resolved = await Effect.runPromise(host!.resolve(dynamic as never));
        expect(resolved).toBe(value);
        return resolved;
      },
      100,
      30,
    );
    expect(baseline).toBeGreaterThan(0);
    expect(hostGet).toBeGreaterThan(0);
    expect(ownedGet).toBeGreaterThan(0);
    expect(runPromisePace).toBeGreaterThan(0);
    expect(memo).toBeGreaterThan(0);
    expect(memoized).toBeGreaterThan(0);
    expect(rebuild).toBeGreaterThan(0);
    await services!.close();
  });
});
