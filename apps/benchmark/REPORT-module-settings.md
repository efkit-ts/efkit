# Efkit before and after: module settings

Before: commit `34cca52f` (the module settings plan, no implementation). After:
`b5f75690` (the plan's nine tasks and one follow-up: direct `ApplicationOptions`
with module-owned settings, `app.logger.format`, `app.shutdown.timeout`,
`events.timeout`, the root error-handler fallback, app-wide `events.middleware`,
class-level global visibility, `app.timezone` and `app.locale`,
`Module({ rootOnly: true })`, then a cheaper event deadline). Node v24.17.0,
pnpm 12.23.0, macOS 27.2.1, Apple M5 (10 logical CPUs, 32 GB). Numbers are
synthetic workloads on one machine; see the [benchmark guide](./README.md) for
the harness and the [transport report](./REPORT.md) for the current run.

## Result

No component case is slower by the 3% gate after six pairs. Event dispatch
moves between -1.9% and +1.3%, the container cases between -7.4% and +1.4%,
and the two startup cases read +1.2% (128 class providers) and +0.8% (32
feature modules around one global module). Two prints crossed the gate and
resolved under finer runs: `registered serviceKey read` read +3.3% after three
pairs and -1.9% after six, and `baseline Effect.succeed(1)`, Effect's own
12 ns operation, prints 12 -> 12.5 ns at 1 ns resolution (twelve runs per
side: 12 -> 12).

The one new cost is opt-in. With `events.timeout: "30 seconds"` a plain
dispatch pays for one timer race: a median +893 ns per dispatch at
`65117374`. Commit `b5f75690` races the execution against a sleeper that fails
with `EventTimeoutError` instead of `Effect.timeoutOrElse`, which wraps every
result in an `Option`; the median cost is now +628 ns. A dispatch without a
deadline takes the unchanged path.

Transport throughput, descriptive only, is within -1.5% and +2.5% in eleven of
the twelve Efkit cells over five runs per side. `WebSocket Middleware` read
-10.4% in the full suite. Twenty alternating pairs of that cell alone give
-0.1% (p = 0.72), and CPU profiles of its server show the same time in every
stage of the path, so the full-suite reading was noise.

## Commits measured

| SHA        | Change                                                                    |
| ---------- | ------------------------------------------------------------------------- |
| `704cc7db` | MS.1: direct application options, module-owned settings, `app.cli.enable` |
| `5fa4b418` | MS.2: `app.logger.format`                                                 |
| `4c3a0923` | MS.3: `app.shutdown.timeout`                                              |
| `cb35c131` | MS.4: `events.timeout`                                                    |
| `8aa6f452` | MS.5: root error-handler fallback                                         |
| `5a86397d` | MS.6: app-wide `events.middleware`; `scope: "global"` removed             |
| `47ce01d1` | MS.7: global visibility only through `@Module({ visibility: "global" })`  |
| `693a33a1` | MS.8: `app.timezone` and `app.locale`                                     |
| `65117374` | MS.9: `Module({ rootOnly: true })`, applied to `LoggerModule`             |
| `b5f75690` | Event deadline raced against a failing sleeper                            |

## Method

Both SHAs ran in detached worktrees with `pnpm install --frozen-lockfile` and
`pnpm build`, so generated reports and build outputs never touched a checkout.
The load average was 3.3 to 5 throughout (the IDE and other processes); no
other benchmark or build ran during timing.

- `pnpm --filter @efkit/events bench:bus` and `pnpm --filter @efkit/core
  bench:di`, six pairs in alternating order (before/after, after/before, and so
  on). Three pairs left `registered serviceKey read` and
  `baseline Effect.succeed(1)` over 3%, so three more were taken.
- Operation counts, as the harness prints them: dispatch cases run 30 blocks of
  200 operations after 200 warm-ups; `registered serviceKey read` is the median
  of five blocks of 1,000 operations; `host committed get`, `owned getFor` and
  `baseline Effect.succeed(1)` run 50 blocks of 1,000 operations after 1,000
  warm-ups; `container memoized resolve` and the `runPromise` baseline run 30
  blocks of 200; `replace registration + view rebuild` runs 30 blocks of 100;
  each startup case runs 30 blocks of 10 boots after 10 warm-ups.
- Each cell below gives the median of the six run medians (the mean of the two
  middle observations) and that side's min-max. Change is
  `(after / before - 1) * 100`. Lower is better for every component number.
- A case over 3% after six pairs was rerun 12 times per side in alternating
  order before any conclusion was drawn.

## Component benchmarks (ns/op, lower is better)

`bench:bus`:

| Case                       |                Before |                 After | Change |
| -------------------------- | --------------------: | --------------------: | -----: |
| pre-bound literal dispatch |   2,689 (2,610–2,753) |   2,695 (2,594–2,825) |  +0.2% |
| generic literal dispatch   | 1,976.5 (1,960–2,036) | 1,979.5 (1,928–2,089) |  +0.2% |
| pattern tier dispatch      |   1,953 (1,934–2,023) | 1,978.5 (1,961–2,001) |  +1.3% |
| selection miss (throws)    | 4,208.5 (4,194–4,256) |   4,194 (4,161–4,360) |  -0.3% |
| registered plain dispatch  | 2,071.5 (2,020–2,095) |   2,058 (2,046–2,078) |  -0.7% |
| registered serviceKey read |   2,965 (2,659–3,089) |   2,910 (2,788–2,982) |  -1.9% |

`bench:di`:

| Case                                   |                    Before |                     After | Change |
| -------------------------------------- | ------------------------: | ------------------------: | -----: |
| baseline Effect.succeed(1)             |                12 (12–13) |              12.5 (12–13) |  +4.2% |
| host committed get                     |                13 (12–13) |                13 (12–13) |  +0.0% |
| owned getFor                           |             106 (103–112) |           107.5 (104–111) |  +1.4% |
| baseline Effect.runPromise(succeed(1)) |           234.5 (203–252) |             221 (211–233) |  -5.8% |
| container memoized resolve             |             216 (193–220) |             200 (195–213) |  -7.4% |
| replace registration + view rebuild    | 198,244 (195,540–203,625) | 197,149 (189,952–199,503) |  -0.6% |

Startup cases, same harness and counts:

| Case                                  |                          Before |                             After | Change |
| ------------------------------------- | ------------------------------: | --------------------------------: | -----: |
| synthetic startup + shutdown          | 1,617,565 (1,601,183–1,660,692) | 1,636,685.5 (1,603,221–1,647,858) |  +1.2% |
| synthetic small graph boot + shutdown |     802,679.5 (783,708–849,071) |         809,156 (799,600–822,933) |  +0.8% |

The synthetic startup case has no import edges: 128 class providers on one
root. The small graph is a temporary fixture, listed under
[Fixtures](#fixtures) and installed in both worktrees:

- A root imports 32 feature modules and a sibling module. One feature imports
  `SharedModule`, which provides `Shared`. The sibling never imports it and
  reads `Shared` through a provider; the test asserts the read equals
  `app.get(Shared)` before timing.
- Candidate: `@Module({ visibility: "global" })` on `SharedModule` and
  `@UseModule(SharedModule)` on the importing feature.
- Baseline: a class-marked global module did not exist. `SharedModule` carries
  `@Module()` and the root imports it with
  `@UseModule(SharedModule, { global: true })`, which the baseline requires of
  a global module. The module set and every other edge are identical.

Flags in the six pairs and their finer reruns:

- `registered serviceKey read` +3.3% after three pairs; six pairs give -1.9%.
- `baseline Effect.succeed(1)` 12 -> 12.5 after six pairs. Both sides span 12
  to 13 ns and the code is Effect's, unchanged in both trees; twelve runs per
  side give 12 -> 12 (before 12 to 14, after 12 to 13).

## Opt-in cost of `events.timeout`

Measured on the candidate only, as an opt-in cost and not a baseline
regression. The fixture boots the registered plain dispatch root twice, with no
timeout and with `events.timeout: "30 seconds"`, checks that both return
`"plain"`, warms both with 200 dispatches, then interleaves 30 blocks of 200
dispatches per side so both applications share JIT warmth. Three pairs ran in
alternating block order at `65117374`, then six at `b5f75690`:

| Tree                       | No ceiling          | 30 seconds ceiling    | Cost per pair (ns)             | Median cost | Change |
| -------------------------- | ------------------- | --------------------- | ------------------------------ | ----------: | -----: |
| `65117374` (timeoutOrElse) | 2,297 (2,273–2,321) | 3,166 (3,066–3,196)   | 745, 893, 899                  |        +893 | +37.8% |
| `b5f75690` (raceFirst)     | 2,378 (2,258–2,543) | 3,036.5 (2,974–3,341) | 1,083, 866, 566, 601, 654, 494 |      +627.5 | +27.7% |

One interleaved process on the `65117374` tree attributed the cost: 1,399 ns
for the plain dispatch, 1,559 ns with only the `CurrentDeadline` reference
provided, 1,864 ns with `Effect.timeoutOrElse` and 1,732 ns with the
`raceFirst` form now used. The rest is the timer race itself, about 0.3 to
0.5 µs: Effect's timeout family forks the execution and a sleeper, and only a
suspended fiber can be interrupted when the deadline passes.

## Transport dispatch (ops/s, higher is better)

Three serial pairs in alternating order, then two more for the noisy
`WebSocket Middleware` cell: five runs per side. Each run, in a worktree built
with `pnpm build && pnpm --filter @efkit/benchmark build`:

```sh
BENCH_ROUNDS=1 BENCH_LANES=8 BENCH_WARMUP_MS=500 BENCH_MEASURE_MS=1000 \
  pnpm --filter @efkit/benchmark start
```

Every run passed the harness audits and wrote `REPORT.md`. The original reports
were saved before timing and restored after. The suite leaves every new setting
unset: no `events.timeout`, no app-wide middleware, no shutdown deadline. p50
and p99 are medians of the per-run percentiles:

| Transport | Profile    |                    Before |                     After | Change | p50 ms        | p99 ms        |
| --------- | ---------- | ------------------------: | ------------------------: | -----: | ------------- | ------------- |
| HTTP      | Bare       |    71,508 (60,060–72,783) |    70,565 (68,256–71,751) |  -1.3% | 0.079 → 0.081 | 0.276 → 0.285 |
| HTTP      | Middleware |    45,434 (41,348–46,373) |    44,923 (39,942–45,445) |  -1.1% | 0.135 → 0.138 | 0.513 → 0.477 |
| HTTP      | DI         |    50,171 (48,210–50,985) |    50,837 (44,381–51,111) |  +1.3% | 0.112 → 0.111 | 0.437 → 0.441 |
| WebSocket | Bare       |  112,331 (94,035–114,557) |  110,627 (95,383–114,314) |  -1.5% | 0.053 → 0.056 | 0.217 → 0.237 |
| WebSocket | Middleware |    72,671 (64,331–76,958) |    65,136 (60,569–72,856) | -10.4% | 0.086 → 0.087 | 0.297 → 0.401 |
| WebSocket | DI         |    83,764 (78,171–86,018) |    85,864 (83,540–89,358) |  +2.5% | 0.072 → 0.072 | 0.266 → 0.221 |
| gRPC      | Bare       |    22,550 (21,094–23,095) |    22,338 (21,057–23,694) |  -0.9% | 0.279 → 0.291 | 2.015 → 2.115 |
| gRPC      | Middleware |    22,608 (21,536–22,769) |    22,751 (20,732–22,812) |  +0.6% | 0.308 → 0.306 | 1.708 → 1.757 |
| gRPC      | DI         |    23,644 (22,826–24,124) |    23,569 (23,462–23,963) |  -0.3% | 0.293 → 0.292 | 1.959 → 1.923 |
| Messaging | Bare       | 370,699 (328,625–383,906) | 376,809 (360,717–382,193) |  +1.6% | 0.019 → 0.019 | 0.038 → 0.034 |
| Messaging | Middleware | 140,212 (138,662–146,679) | 143,738 (133,994–153,456) |  +2.5% | 0.054 → 0.052 | 0.098 → 0.090 |
| Messaging | DI         | 188,187 (184,277–193,272) | 189,967 (182,689–194,849) |  +0.9% | 0.039 → 0.039 | 0.066 → 0.064 |

`WebSocket Middleware` reads -10.4% in the medians. Its five runs are 72,671,
76,958, 64,331, 74,242 and 68,092 before and 65,136, 60,569, 72,856, 63,129
and 67,016 after. Median p50 is 0.086 ms before and 0.087 ms after, server CPU
per operation 22.5 and 22.3 µs, so the gap sits in the tail (p99 0.297 ->
0.401 ms). A permutation test on the ten values gives p = 0.10, `HTTP
Middleware` runs the same Efkit middleware machinery at -1.1%, and no
per-dispatch code on the messaging path changed between the two SHAs. The
cell's run-to-run spread is about 25% on each side.

The cell was then measured on its own, in the same built worktrees, with the
suite's worker, client, audits, lanes, warm-up and window: one cell per
process, baseline and candidate alternating, the order flipped every pair.

| Cell                   | Pairs | Before median (min–max)   | After median (min–max)    | Change | p (permutation) | p50 ms          | p99 ms        | Server CPU µs/op |
| ---------------------- | ----: | ------------------------- | ------------------------- | -----: | --------------: | --------------- | ------------- | ---------------- |
| WebSocket / Middleware |    20 | 74,556 (58,703–77,114)    | 74,492 (66,372–77,110)    |  -0.1% |            0.72 | 0.0857 → 0.0851 | 0.249 → 0.256 | 21.84 → 21.68    |
| WebSocket / Bare       |    10 | 114,838 (111,288–116,526) | 114,528 (101,451–115,220) |  -0.3% |            0.25 | 0.0518 → 0.0516 | 0.195 → 0.210 | 14.01 → 14.11    |
| WebSocket / DI         |    10 | 82,404 (80,903–84,068)    | 82,066 (80,064–83,999)    |  -0.4% |            0.71 | 0.0749 → 0.0752 | 0.247 → 0.239 | 19.88 → 19.98    |
| HTTP / Middleware      |    30 | 46,125 (42,095–48,028)    | 46,005 (43,703–48,244)    |  -0.3% |            0.87 | 0.1278 → 0.1277 | 0.472 → 0.472 | 40.78 → 40.69    |

Three server CPU profiles per side (4 s windows) locate the path and its cost.
A frame enters through the uWS `message` callback in `@efkit/http-uws`, is
decoded and admitted by `UseWS` in `@efkit/messaging-ws`, and is dispatched by
the `EventBus` in `@efkit/events`. The `@efkit/core` lifecycle runner then
runs the 48 middleware hooks around the handler. Inclusive share of server
samples, before → after: uWS callback 59.9% → 60.2%, `UseWS` adapter 9.3% →
9.6%, `EventBus` dispatch 5.6% → 6.2%, lifecycle runner and DI 14.5% → 14.8%,
fixture codec and handler 7.1% → 7.7%, Effect runtime 60.1% → 60.2%. Idle,
program and GC time is 36.4% → 36.3%. No stage moves by more than 0.6
percentage points. The per-function differences are bundle renames and line
shifts from rebuilding, such as the `@efkit/core` chunk (8.7% → 8.5%).
The full-suite reading was noise; there is no regression on this path.

Three pairs, the plan's requirement, gave the same two medians for that cell
(72,671 -> 65,136), `HTTP Bare` -1.8%, `gRPC Bare` -3.2% and `WebSocket DI`
+0.4%; the two added pairs moved those three to -1.3%, -0.9% and +2.5%.

## Per-task gates

Each task passed `pnpm check`, `pnpm docs:check`, the adoption `--check` and
`pnpm benchmark:verify` before its commit. Every gate ran six alternating pairs
between built worktrees.

| Commit     | Scope                                      | Over 3% in the six pairs                                               | Resolution                                                                                                                           |
| ---------- | ------------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `704cc7db` | MS.1 direct options, module-owned settings | `owned getFor` +3.2% (108.5 -> 112)                                    | 16 runs per side 107 -> 108; the settings projection had been moved from the scoped read path into `resolveProvider` before the gate |
| `5fa4b418` | MS.2 `app.logger.format`                   | `generic literal dispatch` +3.6% (three and six pairs)                 | 12 runs per side 1,978 -> 1,977                                                                                                      |
| `4c3a0923` | MS.3 `app.shutdown.timeout`                | `owned getFor` +3.3%                                                   | 16 runs per side 107 -> 108                                                                                                          |
| `cb35c131` | MS.4 `events.timeout`                      | none                                                                   |                                                                                                                                      |
| `8aa6f452` | MS.5 root error-handler fallback           | three cases in a noisy round (load about 5)                            | 12 bus and 16 DI runs per side: pattern tier 1,970 -> 1,986, memoized resolve 215 -> 213, rebuild 200,656 -> 198,631                 |
| `5a86397d` | MS.6 app-wide `events.middleware`          | `host committed get`, `container memoized resolve`, 1 to 6 ns          | 16 runs per side 12 -> 13 (min 12 -> 12) and 216 -> 212 (min 188 -> 199)                                                             |
| `47ce01d1` | MS.7 class-level global visibility         | `generic literal dispatch` +4.0%, `owned getFor` +5.7%                 | 12 bus and 16 DI runs per side 1,960 -> 1,956 and 106 -> 108 (min 103 -> 101)                                                        |
| `693a33a1` | MS.8 `app.timezone`, `app.locale`          | `container memoized resolve` +14.8% in a noisy round                   | 16 runs per side 214 -> 215 (min 202 -> 198)                                                                                         |
| `65117374` | MS.9 `Module({ rootOnly: true })`          | none                                                                   |                                                                                                                                      |
| `b5f75690` | Event deadline race                        | `pre-bound literal dispatch` +4.3%, `container memoized resolve` +5.6% | 16 and 12 runs per side 2,656 -> 2,672 (min 2,610 -> 2,591) and 202 -> 209 (min 193 -> 192)                                          |

## Size

Source lines without blank lines or comments, TypeScript under `packages/` and
`apps/`, tests excluded:

| Package     | Before |  After | Change |
| ----------- | -----: | -----: | -----: |
| core        |  5,696 |  5,872 |   +176 |
| events      |  2,893 |  3,030 |   +137 |
| efkit       |  1,925 |  2,007 |    +82 |
| app         |    768 |    843 |    +75 |
| tasks       |  1,562 |  1,593 |    +31 |
| example-cli |    243 |    270 |    +27 |
| Total       | 31,644 | 32,172 |   +528 |

Files went from 744 to 750. Size did not shrink: the plan adds settings that
did not exist before (`app.*`, module keys and identity, visibility,
`rootOnly`, timezone, locale), 528 lines or 1.7%.

## Not timed

- Shutdown expiry: `app.shutdown.timeout` firing was not timed. The startup
  cases shut down promptly and never reach the deadline.
- Locale and timezone validation and the root-only import check run during
  boot. They are inside the two startup numbers but are not isolated.
- The root error-handler fallback and the logger format selection run on the
  error path and when logging; neither fixture fails or logs.
- App-wide `events.middleware` is declared in no fixture, so its per-dispatch
  cost was not measured. Behavioral tests cover it; tests are not timing
  evidence.
- The transport suite leaves every new setting unset.

## Fixtures

Temporary files under `packages/events/test`, run with
`BENCH_SEAMS=1 pnpm exec vitest run --root ../.. test/<file>` from
`packages/events`, removed after measurement. The small-graph fixture on the
candidate; on the baseline line 19 reads `@Module()`, line 46 is removed, and
line 53 is followed by
`UseModule(SharedModule, { global: true })(GraphRoot);`:

```ts
/**
 * Temporary fixture for the module settings report: boot + shutdown of a small
 * graph, 32 feature modules around one class-marked global module.
 */

import type { ModuleClass } from "@efkit/core/contracts";
import { bootstrap } from "@efkit/app/host";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { reportMedianAsyncNs } from "./support/median-async.js";

const enabled = process.env.BENCH_SEAMS === "1";

class Shared {
  value = "shared";
}

@Module({ visibility: "global" })
@UseLayer(Shared)
class SharedModule {}

/** A provider of the sibling module, which never imports `SharedModule`. */
class SiblingReader {
  *read() {
    return yield* serviceKey(Shared, this);
  }
}
Object.defineProperty(SiblingReader, Symbol.for("efkit:service-dependencies"), {
  value: Object.freeze({ dependencies: () => [Shared] }),
});

@Module()
@UseLayer(SiblingReader)
class Sibling {}

function feature(): ModuleClass {
  class Feature {}
  return Feature;
}
const features = Array.from({ length: 32 }, feature);
for (const item of features) {
  Module()(item);
}
UseModule(SharedModule)(features[0]!);
UseModule(SharedModule)(features[0]!);

@Module()
class GraphRoot {}
for (const item of features) {
  UseModule(item)(GraphRoot);
}
UseModule(Sibling)(GraphRoot);

describe.skipIf(!enabled)("synthetic small graph bench", () => {
  it("measures boot + shutdown of 32 feature modules around one global module", async () => {
    const app = await bootstrap(GraphRoot);
    try {
      const reader = app.get(SiblingReader);
      expect(await Effect.runPromise(Effect.gen(() => reader.read()))).toBe(app.get(Shared));
    } finally {
      await app.shutdown();
    }
    await reportMedianAsyncNs(
      "synthetic small graph boot + shutdown",
      async () => {
        const running = await bootstrap(GraphRoot);
        await running.shutdown();
      },
      10,
      30,
    );
  });
});
```

The opt-in fixture on the candidate; `BENCH_ORDER=reversed` starts each block
with the ceiling side:

```ts
/**
 * Temporary fixture for the module settings report: the opt-in cost of an
 * application-wide `events.timeout` on registered plain dispatch.
 */

import { bootstrap } from "@efkit/app/host";
import { Module, UseLayer, UseModule } from "@efkit/core";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { EventBus, EventModule, On } from "../src/index.js";
import { reportMedianAsyncNs } from "./support/median-async.js";

const enabled = process.env.BENCH_SEAMS === "1";

class Counter {
  value = 7;
}

@On("bench.plain")
class PlainHandler {
  handle() {
    return "plain";
  }
}

@Module()
@UseLayer(Counter)
@UseModule(EventModule.configure({ handlers: [PlainHandler] }))
class PlainRoot {}

type Ceiling = "none" | "30 seconds";

const ceilings: Record<Ceiling, { events: { timeout: string } } | undefined> = {
  none: undefined,
  "30 seconds": { events: { timeout: "30 seconds" } },
};

/** Boots `PlainRoot` under `ceiling` and checks one dispatch, so a measured dispatch is verified and bound. */
async function booted(ceiling: Ceiling) {
  const app = await bootstrap(PlainRoot, ceilings[ceiling]);
  const dispatch = app.get(EventBus).dispatchEffect("bench.plain");
  if ((await Effect.runPromise(dispatch)) !== "plain") {
    await app.shutdown();
    throw new Error("bench.plain returned an unexpected result");
  }
  return {
    name: `registered plain dispatch, events.timeout ${ceiling}`,
    operation: () => Effect.runPromise(dispatch),
    close: () => app.shutdown(),
  };
}

/** Interleaves blocks of both ceilings so they share JIT warmth; same warmup and counts as the plain fixture. */
async function interleaved(first: Booted, second: Booted, inner = 200, outer = 30) {
  const samples = new Map<Booted, number[]>([
    [first, []],
    [second, []],
  ]);
  try {
    for (const measured of samples.keys()) {
      for (let warm = 0; warm < inner; warm += 1) {
        await measured.operation();
      }
    }
    for (let block = 0; block < outer; block += 1) {
      const order = block % 2 === 0 ? [first, second] : [second, first];
      for (const measured of order) {
        const started = process.hrtime.bigint();
        for (let op = 0; op < inner; op += 1) {
          await measured.operation();
        }
        samples.get(measured)!.push(Number(process.hrtime.bigint() - started) / inner);
      }
    }
  } finally {
    await first.close();
    await second.close();
  }
  for (const [measured, values] of samples) {
    values.sort((left, right) => left - right);
    const median = values[Math.floor(outer / 2)]!;
    process.stderr.write(`${measured.name}: ${median.toFixed(0)} ns/op (n=${inner}x${outer})\n`);
  }
}

interface Booted {
  name: string;
  operation: () => Promise<unknown>;
  close: () => Promise<unknown>;
}

describe.skipIf(!enabled)("events.timeout opt-in cost", () => {
  it("measures registered plain dispatch with no timeout and with a 30 seconds ceiling", async () => {
    const none = await booted("none");
    const timeout = await booted("30 seconds");
    if (process.env.BENCH_ORDER === "reversed") {
      await interleaved(timeout, none);
    } else {
      await interleaved(none, timeout);
    }
  });
});
```
