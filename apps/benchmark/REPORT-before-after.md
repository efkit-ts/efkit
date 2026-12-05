# Efkit before and after: event timeouts, named ORM connections, database scaffolding and data codecs

Before: commit `8c746131` (the plans committed, no implementation). After:
`32a7fb7f` (roadmap items 04 to 07: `timeout` on handlers and dispatches,
named MikroORM connections, the `@efkit/typeorm` and `@efkit/drizzle` packages,
the owner's Effect context in handler dispatch, the `module:add` database
choice, and the CSV, NDJSON and JSON-array codecs). Node v24.17.0, darwin
27.2.0, Apple M5 (10 logical CPUs). Numbers are synthetic workloads on one
machine; see the [benchmark guide](./README.md) for the harness and the
[transport report](./REPORT.md) for the current run.

## Transport dispatch: before vs after, and against NestJS

Median closed-loop throughput in operations per second from `pnpm benchmark`
(before: two runs; after: three runs of all 36 cells). "Change" compares the
median of the before runs with the median of the after runs. "vs Nest/Fastify"
and "vs Nest/Express" are how far Efkit is above (`+`) or below (`-`) the
same stack in the same runs, medians again. After runs 1 and 2 were taken
while other processes were active on the machine; after run 3 was taken after
they had finished.

| Transport | Profile     |                Efkit before | Efkit after run 1 |   run 2 |   run 3 | Change | vs Nest/Fastify before |   after | vs Nest/Express before |   after |
| --------- | ----------- | --------------------------: | ----------------: | ------: | ------: | -----: | ---------------------: | ------: | ---------------------: | ------: |
| HTTP      | Bare        |    70,937 (69,090 / 72,784) |            74,873 |  71,690 |  71,411 |  +1.1% |                  -5.1% |   -3.9% |                  +5.7% |  +10.7% |
| HTTP      | Middleware  |    45,849 (45,814 / 45,884) |            47,132 |  48,977 |  44,709 |  +2.8% |                 +23.7% |  +30.3% |                 +45.4% |  +43.5% |
| HTTP      | DI          |    52,087 (51,938 / 52,235) |            52,175 |  55,325 |  52,911 |  +1.6% |                 +10.4% |  +13.1% |                 +44.6% |  +43.5% |
| WebSocket | Bare        | 113,235 (108,903 / 117,567) |           111,484 | 119,970 | 117,274 |  +3.6% |                 +29.7% |  +30.4% |                 +28.5% |  +31.5% |
| WebSocket | Middleware  |    74,406 (72,010 / 76,801) |            77,762 |  75,429 |  73,431 |  +1.4% |                +118.8% | +122.3% |                +127.9% | +120.2% |
| WebSocket | DI          |    86,476 (85,126 / 87,826) |            84,254 |  88,662 |  79,410 |  -2.6% |                 +67.8% |  +48.5% |                 +66.6% |  +55.8% |
| gRPC      | Bare        |    23,649 (23,394 / 23,903) |            24,867 |  24,823 |  23,206 |  +5.0% |                  -2.4% |   -2.4% |                  -3.1% |   -2.8% |
| gRPC      | Middleware  |    22,784 (22,646 / 22,921) |            22,629 |  23,478 |  22,829 |  +0.2% |                 +17.2% |  +19.9% |                 +18.9% |  +17.6% |
| gRPC      | DI          |    23,755 (23,647 / 23,862) |            24,077 |  24,681 |  23,695 |  +1.4% |                 +17.1% |  +13.9% |                 +14.1% |  +15.2% |
| Messaging | Bare        | 381,518 (377,270 / 385,765) |           373,822 | 381,592 | 381,720 |  +0.0% |                  +3.9% |   +3.6% |                  +6.6% |   +1.5% |
| Messaging | Middleware  | 143,285 (142,495 / 144,075) |           140,338 | 148,803 | 148,979 |  +3.9% |                +155.3% | +145.5% |                +152.1% | +154.2% |
| Messaging | DI          | 189,410 (183,117 / 195,703) |           184,930 | 191,102 | 189,707 |  +0.2% |                 +63.6% |  +60.0% |                 +65.8% |  +61.5% |
| HTTP      | 1/map       |    74,394 (73,875 / 74,913) |            76,768 |  76,505 |  73,658 |  +2.8% |                  +1.1% |   +0.8% |                 +13.0% |  +11.2% |
| WebSocket | 1/map       | 114,703 (114,763 / 114,643) |           119,610 | 118,198 | 116,065 |  +3.0% |                 +29.6% |  +26.7% |                 +29.9% |  +32.9% |
| gRPC      | 1/map       |    25,072 (25,460 / 24,684) |            26,643 |  26,006 |  24,960 |  +3.7% |                  +6.3% |   +3.5% |                  +3.1% |   +3.8% |
| Messaging | 1/map       | 366,862 (354,318 / 379,406) |           372,382 | 389,958 | 377,512 |  +2.9% |                  +0.7% |   +3.9% |                  +1.6% |   +2.0% |
| HTTP      | 1/pattern   |    69,289 (71,846 / 66,731) |            73,630 |  71,573 |  70,168 |  +3.3% |                  -7.7% |   -0.8% |                  +3.0% |   +9.6% |
| WebSocket | 1/pattern   | 110,930 (109,740 / 112,120) |           107,903 | 111,469 | 111,441 |  +0.5% |                 +24.7% |  +27.2% |                 +23.8% |  +25.1% |
| gRPC      | 1/pattern   |    25,323 (25,207 / 25,439) |            25,365 |  25,392 |  25,468 |  +0.3% |                  +5.2% |   +6.0% |                  +4.6% |   +5.5% |
| Messaging | 1/pattern   | 348,798 (341,495 / 356,101) |           342,337 | 340,151 | 342,067 |  -1.9% |                  -3.1% |   -5.0% |                  -3.7% |   -3.4% |
| HTTP      | 32/map      |    72,044 (69,321 / 74,766) |            73,065 |  70,256 |  71,727 |  -0.4% |                  -2.0% |   -0.8% |                 +12.8% |  +12.2% |
| WebSocket | 32/map      | 109,357 (102,201 / 116,513) |           113,777 | 113,436 | 111,973 |  +3.7% |                 +23.7% |  +29.8% |                 +23.9% |  +28.7% |
| gRPC      | 32/map      |    25,259 (24,991 / 25,526) |            26,396 |  25,024 |  25,567 |  +1.2% |                  +6.5% |   +6.9% |                  +6.7% |   +3.1% |
| Messaging | 32/map      | 371,744 (364,672 / 378,816) |           368,299 | 369,089 | 361,569 |  -0.9% |                  +3.5% |   +1.5% |                  +2.5% |   +1.5% |
| HTTP      | 32/pattern  |    69,622 (65,897 / 73,346) |            72,834 |  72,421 |  70,037 |  +4.0% |                  -2.0% |   -2.9% |                  +8.0% |  +13.7% |
| WebSocket | 32/pattern  | 108,420 (104,843 / 111,997) |           111,985 | 110,716 | 109,162 |  +2.1% |                 +23.1% |  +25.6% |                 +22.0% |  +23.6% |
| gRPC      | 32/pattern  |    24,299 (23,803 / 24,794) |            25,476 |  25,086 |  24,380 |  +3.2% |                  +2.2% |   +5.0% |                  +0.9% |   +3.2% |
| Messaging | 32/pattern  | 343,524 (333,148 / 353,899) |           343,865 | 344,981 | 330,234 |  +0.1% |                  -3.6% |   -4.7% |                  -5.1% |   -5.7% |
| HTTP      | 512/map     |    71,498 (70,572 / 72,423) |            73,184 |  70,490 |  66,721 |  -1.4% |                  +2.1% |   +3.5% |                +130.2% | +132.6% |
| WebSocket | 512/map     | 111,385 (108,636 / 114,134) |           111,715 | 110,880 | 109,003 |  -0.5% |                 +25.0% |  +26.9% |                 +24.0% |  +20.8% |
| gRPC      | 512/map     |    24,874 (24,248 / 25,499) |            24,964 |  24,988 |  25,069 |  +0.5% |                  +1.9% |   +7.8% |                  +1.7% |   +0.7% |
| Messaging | 512/map     | 362,031 (357,960 / 366,101) |           371,221 | 367,718 | 344,414 |  +1.6% |                  -1.5% |   +1.1% |                  -0.7% |   -1.6% |
| HTTP      | 512/pattern |    71,184 (69,379 / 72,989) |            72,592 |  69,512 |  67,556 |  -2.3% |                  +1.1% |   -1.4% |                +133.3% | +121.5% |
| WebSocket | 512/pattern | 109,696 (109,325 / 110,066) |           108,415 | 112,902 | 106,920 |  -1.2% |                 +23.8% |  +22.8% |                 +24.0% |  +19.9% |
| gRPC      | 512/pattern |    24,854 (24,398 / 25,310) |            25,773 |  25,708 |  25,263 |  +3.4% |                  +2.5% |   +4.4% |                  +3.3% |   +2.4% |
| Messaging | 512/pattern | 333,086 (328,644 / 337,528) |           334,127 | 340,267 | 319,713 |  +0.3% |                  -8.5% |  -11.2% |                  -9.1% |   -9.8% |

Efkit's own throughput rose in 20 of 36 cells and stayed within 0.5% in 10.
The six cells below the before median are `WebSocket DI` (-2.6%), `HTTP
512/pattern` (-2.3%), `Messaging 1/pattern` (-1.9%), `HTTP 512/map` (-1.4%),
`WebSocket 512/pattern` (-1.2%) and `Messaging 32/map` (-0.9%). Each is inside
its own run-to-run spread: `WebSocket DI` reads 85,126 to 87,826 before and
79,410 to 88,662 after, and `HTTP 512/pattern` 69,379 to 72,989 before and
67,556 to 72,592 after. `Messaging 1/pattern` is the one cell whose three
after runs (340,151 to 342,337) all sit below the higher before run (356,101);
they match the lower before run (341,495), and the two before runs differ by
4.3% between themselves.

Against Nest/Fastify, Efkit leads in 27 of 36 cells after the change and led
in 27 before; against Nest/Express it leads in 31 both times. The cells where
it trails are the same kind as before: bare HTTP and bare gRPC, which are bound
by the codec and the loopback transport rather than by the framework, the HTTP
literal and pattern routing cells, which trail Nest/Fastify by 1% to 3% after
(by up to 7.7% before), and the Messaging pattern cells, which trail
Nest/Fastify by 3% to 9% before and 5% to 11% after.

## Component benchmarks

Interleaved pairs of the same command in the before and after trees, with the
order alternated to cancel drift. Medians of the pairs; the gate is "no case
more than 3% slower".

`pnpm --filter @efkit/events bench:bus`, 3 pairs (ns/op unless noted):

| Case                              |    Before |     After | Change |
| --------------------------------- | --------: | --------: | -----: |
| pre-bound literal dispatch        |     2,530 |     2,615 |  +3.4% |
| generic literal dispatch          |     1,923 |     1,996 |  +3.8% |
| pattern tier dispatch             |     1,928 |     1,950 |  +1.1% |
| selection miss (throws)           |     4,312 |     4,155 |  -3.6% |
| registered plain dispatch         |     1,934 |     2,012 |  +4.0% |
| registered serviceKey read        |     2,781 |     2,567 |  -7.7% |
| synthetic startup + shutdown (us) | 1,503,650 | 1,519,638 |  +1.1% |

`pnpm --filter @efkit/core bench:di`, 3 pairs:

| Case                                   |  Before |   After | Change |
| -------------------------------------- | ------: | ------: | -----: |
| baseline Effect.succeed(1)             |      12 |      12 |   0.0% |
| host committed get                     |      13 |      13 |   0.0% |
| owned getFor                           |     106 |     103 |  -2.8% |
| baseline Effect.runPromise(succeed(1)) |     221 |     213 |  -3.6% |
| container memoized resolve             |     216 |     280 |  29.6% |
| replace registration + view rebuild    | 193,686 | 201,318 |   3.9% |

Three `bench:bus` dispatch cases and one `bench:di` case read above the 3%
gate, so the dispatch path was attributed before any conclusion was drawn.
The dispatch code changed in two places: `EventBus` now reads an optional
`timeout` on each dispatch, and it checks once whether the handler's owner
sees Effect-key providers before projecting the owner's context. Four
measurements locate the cost of those changes:

- Same checkout, `packages/events/src` at the before commit and at the after
  commit, 9 interleaved pairs: every dispatch case within 1.6% (`pre-bound
  literal dispatch` -1.2%, `generic literal dispatch` -1.6%, `registered plain
  dispatch` +2.6%).
- Same checkout, the whole tree at the before commit and at the after commit,
  9 pairs: within 1% on the prepared cases and +1.9% on `registered plain
  dispatch`.
- The before worktree against the after checkout, 30 pairs of the dispatch
  cases: `generic literal dispatch` 0.0%, `pattern tier dispatch` +0.9%,
  `selection miss` -0.6%, `registered plain dispatch` +2.1%, `pre-bound literal
  dispatch` +2.8%. The last two cases read 1,930 to 2,357 and 2,520 to 3,155
  for identical code across processes, so their medians move by this much
  between runs.
- Both changes inside one process, alternating 400 blocks of the same
  dispatch with and without the owner check, and 9 interleaved pairs with the
  `timeout` code removed: the owner check costs 0.1% and the timeout code
  0.4%, both within the block-to-block spread.

No dispatch change was made: the code the two items added to the hot path
measures at about 1 ns per dispatch, and the gate readings above 3% are the
process-to-process variance of the bench, not of the code. Two `bench:di`
numbers need the same note. `container memoized resolve` is bimodal in both
trees (201 to 290 ns after, 212 to 285 before); its median lands on a
different mode in each set of three runs. `replace registration + view
rebuild` (+3.9%, 193,686 to 201,318 ns) is a 100-iteration case whose three
pairs read 191,203 to 193,769 before and 192,066 to 203,171 after: two of the
three after pairs fall inside the before range. The registration path changed
only by one more empty view that is cleared with the others, so the reading is
kept as a watch item for the next gate, not treated as a regression.

Each of the three after runs passed its per-cell audit (`pnpm benchmark` writes
the report only after every Efkit and Nest cell is verified).

## What the numbers do and do not cover

- `pnpm benchmark` does not exercise request or transient providers; its DI
  profile times 128 singleton lookups per operation on both stacks. It also
  does not exercise the new code paths directly: no benchmark dispatches with
  a `timeout`, and none of the benchmark modules declares Effect-key
  providers, so the owner projection takes its no-op branch. `pnpm
  benchmark:verify` was not run separately after the change.
- After runs 1 and 2 were taken while other processes were active on the
  machine. The medians above use the middle of the three after runs;
  `WebSocket DI` and `HTTP 512/map` differ from the other two after runs by
  more than their before spread, and a second run with those processes
  finished was not taken.
- Startup and dependency acquisition are outside the transport measurement;
  the component benches above are the only startup evidence.
- Run the transport suite at least twice before reading a single cell; the
  per-cell ranges in [REPORT.md](./REPORT.md) show the spread.
