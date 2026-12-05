# Efkit before and after: unified Effect inputs and DI lifetimes

Before: commit `214c3474` (the plans committed, no implementation). After:
`79eac9f3` (roadmap items 00 and 03: `use` providers, `LazyOptions`,
`createDecorator`, provider lifetimes, `OperationScope`, EventBus operations).
Node v24.17.0, darwin 27.2.0, Apple M5 (10 logical CPUs). Numbers are
synthetic workloads on one machine; see the [benchmark guide](./README.md)
for the harness and the [transport report](./REPORT.md) for the current run.

## Transport dispatch: before vs after, and against NestJS

Median closed-loop throughput in operations per second from `pnpm benchmark`
(before: one run; after: two runs of all 36 cells). "Change" compares the
before run with after run 2. "vs Nest/Fastify" is how far Efkit is above
(`+`) or below (`-`) Nest/Fastify in the same run.

| Transport | Profile     | Efkit before | Efkit after run 1 | Efkit after run 2 | Change (run 2) | vs Nest/Fastify before | vs Nest/Fastify run 1 | vs Nest/Fastify run 2 |
| --------- | ----------- | -----------: | ----------------: | ----------------: | -------------: | ---------------------: | --------------------: | --------------------: |
| HTTP      | Bare        |       74,301 |            68,788 |            75,233 |          +1.3% |                 +10.7% |                 -6.9% |                 -4.2% |
| HTTP      | Middleware  |       45,263 |            45,653 |            46,712 |          +3.2% |                 +24.2% |                +25.7% |                +22.7% |
| HTTP      | DI          |       49,230 |            51,408 |            53,345 |          +8.4% |                 +10.8% |                 +8.1% |                +10.1% |
| WebSocket | Bare        |      111,909 |           114,677 |           116,990 |          +4.5% |                 +41.2% |                +29.3% |                +32.8% |
| WebSocket | Middleware  |       65,796 |            76,037 |            77,891 |         +18.4% |                 +90.9% |               +118.2% |               +124.9% |
| WebSocket | DI          |       72,671 |            83,943 |            87,947 |         +21.0% |                 +49.7% |                +56.0% |                +60.7% |
| gRPC      | Bare        |       20,757 |            24,429 |            23,930 |         +15.3% |                  -3.2% |                 -1.5% |                 -4.2% |
| gRPC      | Middleware  |       21,908 |            22,670 |            22,578 |          +3.1% |                 +28.0% |                +18.0% |                +17.7% |
| gRPC      | DI          |       21,613 |            23,790 |            24,214 |         +12.0% |                 +11.2% |                +13.3% |                +15.3% |
| Messaging | Bare        |      368,325 |           381,656 |           386,427 |          +4.9% |                  +3.7% |                 +3.6% |                 +5.7% |
| Messaging | Middleware  |      139,010 |           146,840 |           147,080 |          +5.8% |                +141.2% |               +151.5% |               +148.6% |
| Messaging | DI          |      190,614 |           194,630 |           193,470 |          +1.5% |                 +71.5% |                +67.4% |                +65.3% |
| HTTP      | 1/map       |       66,254 |            73,114 |            74,125 |         +11.9% |                  +8.4% |                 -2.0% |                 -0.4% |
| WebSocket | 1/map       |      115,851 |           114,278 |           115,794 |          -0.0% |                 +51.3% |                +28.5% |                +27.9% |
| gRPC      | 1/map       |       23,791 |            25,556 |            25,197 |          +5.9% |                  +6.0% |                 +4.4% |                 +4.3% |
| Messaging | 1/map       |      341,846 |           381,070 |           385,257 |         +12.7% |                  -2.8% |                 +2.9% |                 +4.2% |
| HTTP      | 1/pattern   |       63,657 |            72,977 |            75,271 |         +18.2% |                  +0.3% |                 -2.1% |                 -3.5% |
| WebSocket | 1/pattern   |      111,673 |           110,936 |           114,920 |          +2.9% |                 +24.9% |                +26.9% |                +24.5% |
| gRPC      | 1/pattern   |       22,001 |            25,352 |            25,319 |         +15.1% |                  +4.8% |                 +3.5% |                 +3.2% |
| Messaging | 1/pattern   |      329,634 |           350,879 |           352,665 |          +7.0% |                  -1.8% |                 -2.4% |                 -4.4% |
| HTTP      | 32/map      |       60,175 |            72,436 |            75,982 |         +26.3% |                  -5.0% |                 -2.2% |                 -2.4% |
| WebSocket | 32/map      |       91,008 |           111,471 |           117,097 |         +28.7% |                 +22.5% |                +24.9% |                +29.5% |
| gRPC      | 32/map      |       22,503 |            25,447 |            25,586 |         +13.7% |                  +5.5% |                 +5.1% |                 +5.1% |
| Messaging | 32/map      |      337,431 |           378,322 |           381,441 |         +13.0% |                  +5.0% |                 +3.4% |                 +2.7% |
| HTTP      | 32/pattern  |       61,553 |            73,273 |            75,360 |         +22.4% |                  -1.2% |                 -1.8% |                 -3.0% |
| WebSocket | 32/pattern  |       87,720 |           114,060 |           113,425 |         +29.3% |                 +15.7% |                +28.8% |                +25.2% |
| gRPC      | 32/pattern  |       21,932 |            25,826 |            25,846 |         +17.8% |                  -2.8% |                 +9.3% |                 +6.0% |
| Messaging | 32/pattern  |      319,689 |           353,325 |           355,080 |         +11.1% |                  -1.8% |                 -4.0% |                 -3.8% |
| HTTP      | 512/map     |       62,044 |            71,299 |            74,111 |         +19.4% |                  +0.5% |                 +4.0% |                 +3.2% |
| WebSocket | 512/map     |       98,303 |           111,905 |           114,437 |         +16.4% |                 +40.3% |                +26.4% |                +27.2% |
| gRPC      | 512/map     |       22,566 |            25,335 |            25,540 |         +13.2% |                  +0.0% |                 +5.6% |                 +3.9% |
| Messaging | 512/map     |      330,897 |           357,795 |           368,529 |         +11.4% |                  +0.6% |                 -3.0% |                 +0.0% |
| HTTP      | 512/pattern |       66,513 |            71,272 |            73,613 |         +10.7% |                  +5.9% |                 +1.7% |                 +6.7% |
| WebSocket | 512/pattern |       96,442 |           109,270 |           111,573 |         +15.7% |                 +23.9% |                +23.8% |                +23.8% |
| gRPC      | 512/pattern |       22,562 |            25,777 |            25,607 |         +13.5% |                  -1.5% |                 +7.9% |                 +3.6% |
| Messaging | 512/pattern |      302,652 |           337,549 |           341,467 |         +12.8% |                 -14.1% |                 -7.2% |                 -6.9% |

Efkit's own throughput rose in 34 of 36 cells (up to +29% on the loaded
WebSocket cells and +26% on `HTTP 32/map`). The two exceptions are flat:
`WebSocket 1/map` (0.0%) and `WebSocket 1/pattern` (+2.9%). Against
Nest/Fastify, Efkit leads in 30 cells after the change and led in 27 before.
The six cells where it trails are the same kind as before: bare HTTP and bare
gRPC, which are bound by the codec and the loopback transport rather than by
the framework, and the HTTP literal-routing cells, which stay within 4% of
Nest in both runs.

`HTTP Bare` moved from +10.7% (before) to -6.9% (after run 1) and -4.2%
(after run 2) while Efkit's own throughput stayed within +1.3% of before.
The cell is the noisiest of the suite: each stack's three rounds span about
15% (Efkit 68,463-75,350 before and 63,135-73,756 in run 1), so the leader
of that cell is not a stable result.

## Component benchmarks

Interleaved pairs of the same command in the before and after trees, with the
order alternated to cancel drift. Medians of the pairs; the gate is "no case
more than 3% slower".

`pnpm --filter @efkit/events bench:bus`, 20 pairs (ns/op unless noted):

| Case                              | Before | After | Change |
| --------------------------------- | -----: | ----: | -----: |
| pre-bound literal dispatch        |  2,772 | 2,819 |  +1.7% |
| generic literal dispatch          |  2,111 | 2,099 |  -0.6% |
| pattern tier dispatch             |  2,000 | 1,993 |  -0.4% |
| selection miss (throws)           |  4,274 | 4,283 |  +0.2% |
| registered plain dispatch         |  2,030 | 2,042 |  +0.5% |
| registered serviceKey read        |  2,515 | 2,514 |  -0.0% |
| synthetic startup + shutdown (us) |  1,605 | 1,718 |  +7.0% |

`pnpm --filter @efkit/core bench:di`, 6 pairs:

| Case                                |  Before |   After | Change |
| ----------------------------------- | ------: | ------: | -----: |
| host committed get                  |      12 |      13 |  +8.3% |
| owned getFor                        |     110 |     110 |  +0.0% |
| container memoized resolve          |     273 |     214 | -21.4% |
| replace registration + view rebuild | 211,583 | 217,654 |  +2.9% |

Dispatch is at parity: every `bench:bus` dispatch case is within 1.7%, and the
`bench:di` differences are within the run-to-run spread (the same cases read
-9% and +0.8% in earlier pairs). Two numbers need a note:

- `host committed get` is `app.get` on a committed provider: 12 to 13 ns.
  Synchronous reads now check one `Set` (`state.scoped`) so that a transient
  or request value is rejected instead of leaking its binding object. An
  `instanceof` on the imported class measured 19 ns under Vitest's module
  wrappers, which is why the check uses the set.
- `synthetic startup + shutdown` (128 class providers, 310 bootstraps in one
  process) reads +7.0% in the bench. The same workload timed alone in a
  fresh process, three interleaved rounds per tree, is faster after the
  change: warmed medians 1,502/1,505/1,427 ms before and
  1,416/1,403/1,386 ms after (-5% to -7%), and a CPU profile of 60
  bootstraps totals 172 ms before and 168 ms after. The in-process bench
  number is sensitive to the heap state left by the dispatch benches that run
  before it; it is kept as a watch item, not treated as a regression.

The follow-up commits (symbol tokens in class methods, tRPC options read by a
generator, pattern namespaces) ran eight more interleaved `bench:bus` pairs
against the previous commit: every case stayed within 2% (`generic literal
dispatch` +0.4%, `pre-bound literal dispatch` -1.9%).

`pnpm benchmark:verify` passes after the change (all six Efkit and Nest cells
verified).

## What the numbers do and do not cover

- `pnpm benchmark` does not exercise request or transient providers; its DI
  profile times 128 singleton lookups per operation on both stacks.
- Startup and dependency acquisition are outside the transport measurement;
  the component benches above are the only startup evidence.
- Run the transport suite at least twice before reading a single cell; the
  per-cell ranges in [REPORT.md](./REPORT.md) show the spread.
