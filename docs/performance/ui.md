# UI framework SSR comparison

> For maintainers comparing Efkit UI with React frameworks. Kind: reference.

This document compares Efkit UI's Ripple, React and Lit runtimes with Next.js, React Router, Waku,
TanStack Start and Vike on the same production SSR workload. The executable suite, raw tables and
per-check details live in [apps/ui-benchmark](../../apps/ui-benchmark/README.md) and its generated
[REPORT.md](../../apps/ui-benchmark/REPORT.md). The SSR metric hierarchy is in
[ssr.md](./ssr.md); run `pnpm benchmark:ui` to reproduce.

## Position

Efkit UI (Ripple) is the fastest candidate on every non-streaming route in the comparison (median of
three 1000 ms rounds at concurrency 8):

| Route                        | Efkit Ripple | Efkit React |   Efkit Lit |       Next.js |  React Router |          Waku | TanStack Start |        Vike |
| ---------------------------- | -----------: | ----------: | ----------: | ------------: | ------------: | ------------: | -------------: | ----------: |
| `/` ops/s                    |       16,985 |      12,206 |      13,174 |         1,987 |         5,236 |         3,003 |          9,587 |       4,323 |
| `/users?filter=London` ops/s |       15,736 |      11,276 |      11,421 |         1,852 |         5,062 |         2,824 |          7,937 |       3,934 |
| `/users/2` ops/s             |       16,171 |      12,217 |      11,951 |         1,935 |         5,610 |         2,959 |          8,806 |       4,028 |
| CPU µs/op (home)             |        113.6 |       172.1 |       153.9 |         917.8 |         373.9 |         573.8 |          235.6 |       441.1 |
| HTML bytes (home, gzip)      |  1,144 (589) | 1,062 (566) | 2,052 (789) | 5,555 (1,690) | 5,213 (1,966) | 5,276 (1,977) |  2,603 (1,303) | 1,624 (676) |

Efkit UI's Lit and React runtimes follow on all three routes, within 8% of each other: Lit leads
on `/` and `/users?filter=London`, React on `/users/2`, and Lit uses about 11% less CPU per home
document. Both use less CPU per document than every non-Efkit candidate. The Ripple runtime removes React's server-render and flight work; the shared
Efkit platform keeps layout/page loads, payload construction and response writing small.

The browser numbers show the same shape for delivery: Lit ships the least JavaScript (222.8 KB,
with 2.1 KB of HTML on `/`) and Ripple the next least (235.8 KB, with 1.1 KB of HTML). Time to
hydration-driven interaction is 35.5 ms for Lit, 36.0 ms for Vike, 36.6 ms for Ripple, 39.8 ms for
React Router, 40.7 ms for Waku, 41.8 ms for TanStack Start, 43.5 ms for Next.js and 46.8 ms for
Efkit React. First contentful paint and LCP are 16–28 ms across candidates and TTFB is 1.1–2.7 ms
on loopback. Client-side navigation from `/` to `/users` takes 72.0–76.1 ms on the three Efkit
runtimes and 88.4–99.4 ms on the others.

Streaming is comparable across candidates: every framework sends the `/stream` shell in 1.4–4.3 ms
and completes after the fixed 100 ms late region at 102.3–106.3 ms. Ripple's streamed response is
2,962 bytes, down from 6,056 bytes, after minifying the server build and its inline
stream runtime. The `/stream` load row is latency-bound (74–77 ops/s at 8 lanes), so the probe table
in `REPORT.md` is the meaningful streaming comparison.

Server-action round trips in the browser are 4.2 ms (Ripple), 4.5 ms (React), 4.0 ms (Lit),
5.5 ms (Next.js), 6.2 ms (React Router), 5.4 ms (Waku), 2.9 ms (TanStack Start) and 3.3 ms (Vike). Action behavior is
verified across all candidates; wire formats and client runtimes differ.

Cold startup is 88.4 ms (Ripple), 104.1 ms (React), 105.8 ms (Lit), 267.0 ms (Next.js), 159.2 ms
(React Router), 145.3 ms (Waku), 408.2 ms (TanStack Start) and 148.2 ms (Vike). Build time is
778 ms for Ripple, 567 ms for React, 560 ms for Lit, 903 ms for Next.js, 397 ms for React Router,
448 ms for Waku, 596 ms for TanStack Start and 555 ms for Vike. See [Startup and build](#startup-and-build).

## Feature parity

All candidates, including the `efkit-lit` runtime, pass the same 10-check feature audit against their production builds:

1. SSR home: root layout, page data, charset/viewport metadata and title.
2. SSR users: nested layouts, query filtering and loaded list data.
3. SSR user detail: dynamic route params.
4. 404 error page with status 404.
5. 500 error response with status 500.
6. Streaming: shell before the 100 ms late region, with the late content in the completed response.
7. Hydration + server action updates the DOM without a document reload.
8. Server action persists server state across a reload.
9. Client navigation retains layout state and does not reload the document.
10. 500 error page renders its status and message in the browser.

Each candidate implements the same routes and DOM markers in `apps/ui-benchmark/frameworks/`:
Next.js uses App Router with `force-dynamic`, Server Actions and Suspense; React Router uses
framework-mode loaders/actions and deferred `Await`; Waku uses React Server Components and inline
`"use server"` functions; TanStack Start uses `createServerFn` and deferred `Await`; Vike uses
`vike-react`, `+data` streaming and a Hono API route for mutations (Vike core has no server-action
primitive). Efkit UI uses `@Page`/`@Layout`, `handle()`, `@Action`/`useDispatcher`, and streaming
`@try`/Suspense.

Efkit-specific features outside the common framework surface — named slots and slot pages, typed
`effect/ui` Route schemas, `x-efkit-have`/ETag payload reuse, per-module DI/middleware scoping of
each `handle()`, and specificity-ranked `@ErrorPage` matching — remain covered by the UI package
tests (285 tests across `@efkit/ui-platform`, `@efkit/ui-platform-ripple` and
`@efkit/ui-platform-react`).

## Content parity and payload sizes

The smaller Efkit responses are not missing page content. A direct comparison of the production
output for all seven candidates across `/`, `/users?filter=London`, `/users/2`, `/action` and
`/stream` found the same headings, body text, links and buttons in both the SSR HTML and the
hydrated browser DOM. The `/stream` late region resolves to the same `ready` content in every
candidate; its shell differs only in the framework's streaming placeholder.

That comparison found one real fixture gap: the Efkit React layout omitted the `<meta charset>` and
viewport tags that Ripple and every other candidate rendered. The layout now renders them and the
feature audit checks charset, viewport and title metadata for every candidate. The corrected React
home document is 1,062 bytes (previously 970).

### HTML

All candidates emit roughly the same 750–840 bytes of document and visible markup on `/`. The
remaining bytes are framework bootstrap and serialization:

| Framework         | Total | Markup | Inline scripts | Links/preloads | Comments | Whitespace |
| ----------------- | ----: | -----: | -------------: | -------------: | -------: | ---------: |
| Efkit UI (React)  | 1,062 |    750 |            278 |              0 |        0 |         34 |
| Efkit UI (Ripple) | 1,144 |    751 |            278 |              0 |       79 |         36 |
| Vike              | 1,624 |    803 |            319 |            310 |        0 |        192 |
| TanStack Start    | 2,603 |    787 |          1,601 |            161 |       17 |         37 |
| React Router      | 4,119 |    840 |          2,838 |            368 |       34 |         39 |
| Waku              | 5,276 |    769 |          4,102 |            369 |        0 |         36 |
| Next.js           | 5,555 |    752 |          4,636 |             98 |       34 |         35 |

- **Efkit React** carries only the client script tag and the compact Efkit payload JSON in its 278
  script bytes.
- **Efkit Ripple** carries the same content and payload plus 79 bytes of hydration comment markers
  (`<!--[-->`/`<!--]-->` and the head marker), which accounts for the 82-byte difference from React.
- **Vike** adds `modulepreload` links, page/global context JSON and template whitespace.
- **TanStack Start** inlines its router manifest and dehydration data (1.6 KB).
- **React Router** inlines router context, the route manifest and loader-data stream scripts (2.8 KB)
  plus modulepreload links.
- **Waku** inlines its hydration bootstrap and the React Server Components flight payload (4.1 KB)
  that serializes the tree again.
- **Next.js** inlines the Turbopack bootstrap and the `self.__next_f` flight payload (4.6 KB) that
  serializes the rendered tree again.

### JavaScript

Browser JS totals are uncompressed response bodies loaded for `/` plus the client navigation to
`/users`, so they include any route chunk fetched during that navigation. Source-map attribution of
the Efkit production bundles gives:

| Bundle         |    Total | Composition                                                                                                                                                                                |
| -------------- | -------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Efkit Ripple   | 235.7 KB | Effect 109.5 KB (46.4%), Ripple runtime 38.1 KB (16.2%), Efkit core 37.7 KB (16.0%), UI platform 20.2 KB (8.6%), devalue 10.8 KB (4.6%), UI adapter and app ~8 KB, remaining runtime glue. |
| Efkit React    | 413.8 KB | React DOM 206.3 KB, React 8.1 KB, scheduler 3.5 KB (~218 KB total), Effect 109.5 KB, Efkit core 37.7 KB, UI platform 20.2 KB, devalue 10.8 KB, React UI adapter and app ~15 KB.            |
| Waku           | 280.5 KB | React stack (~218 KB) plus Waku's client/RSC runtime and route code.                                                                                                                       |
| Vike           | 306.2 KB | React stack (~218 KB) plus vike-react/vike client runtime and route code.                                                                                                                  |
| TanStack Start | 351.0 KB | React stack (~218 KB) plus TanStack Router/Start client runtime and route code.                                                                                                            |
| React Router   | 364.2 KB | React stack (~218 KB) plus React Router client runtime, route modules and data helpers.                                                                                                    |
| Next.js        | 467.4 KB | React stack (~218 KB) plus App Router/RSC client runtime, router chunks and Turbopack runtime.                                                                                             |

Efkit React is larger than Waku and Vike because it ships Effect and Efkit's core/platform (~160 KB)
in the browser; it is smaller than Next.js, React Router and TanStack Start because their
router/RSC client runtimes are larger than Effect plus the Efkit runtime. Efkit Ripple replaces the
React stack (~218 KB) with the Ripple runtime (~38 KB), which is why it has the smallest JS total.
Marking the UI/core packages side-effect-free lets the browser bundle drop unused UI feature modules;
lazy-loading Effect's Stream runtime keeps it out of the initial entry until a streaming action is
used. There are no benchmark stylesheets, so CSS bytes are 0 for every candidate.

## Optimization record

The baseline below is the first benchmark pass (1 round, 600 ms window, 200 ms warmup); the after
numbers are the 3-round run at the end of that pass (1200 ms window, 400 ms warmup, 5 browser runs). Settings
differ, so the comparison is directional rather than a paired statistical test; the profile evidence
and the same-workload 2-round intermediate run showed the same direction.

| Route / runtime                 | Baseline ops/s | After ops/s | Baseline CPU µs/op | After CPU µs/op |
| ------------------------------- | -------------: | ----------: | -----------------: | --------------: |
| `/` — Ripple                    |         11,293 |      15,725 |             182.84 |          118.64 |
| `/` — React                     |          7,979 |      11,167 |             268.75 |          178.53 |
| `/users?filter=London` — Ripple |         12,877 |      14,548 |             164.25 |          124.25 |
| `/users?filter=London` — React  |          8,180 |      10,642 |             258.39 |          178.43 |
| `/users/2` — Ripple             |         13,405 |      15,361 |             134.11 |          117.52 |
| `/users/2` — React              |          9,673 |      11,545 |             189.33 |          165.22 |

Changes kept, all preserving the UI interfaces and feature behavior:

- **Request path allocation reduction (`ui-platform/src/services/render-page.ts`).** One URL parse
  per request; `readHave` and the `volatile` set only allocated when needed; shared empty
  set/slots/query/parents/record; layout prefix snapshots reused between handler inputs and view
  props; only the loads that run become Effects, with a single load executed directly instead of
  through `Effect.all`; slot maps and view maps skipped when a page has no slots; payload/view objects
  built by assignment instead of empty conditional spreads; response headers/status supplied at
  construction instead of copying the response twice.
- **Precompiled owned event dispatch (`render-page.ts`, `ui-host.ts`, `event-bus-context.ts`).**
  `handle()` dispatches are prepared once per handler with `prepareContextDispatch(..., "owned")`
  instead of looking up/binding each request. `adoptContext` copies own properties into
  `Object.create(parent)` instead of `Object.setPrototypeOf`, and `copyContext`'s property-descriptor
  copy is avoided for owned contexts. `uiHost` is cached per container/subject.
- **Cheaper read tracking and route patterns.** `trackReads` defines getters for `request`/`event`
  instead of allocating a Proxy; `routePattern` caches compiled patterns; `pageContext` and the
  render path share a frozen empty query object when there is no query.
- **Single-allocation assets, payload and template.** `uiAssets.tags()` caches its joined tag string;
  `uiDocumentTemplate` caches the asset prefix; `uiPayloadScript` skips `replaceAll` when the JSON
  has no `<`; `streamPage` uses `Effect.flatMap(Effect.promise(...))` and aborts streams with a
  non-`undefined` reason to avoid constructing an `AbortError` `DOMException` on every completed
  response.
- **Direct handler lookup.** `UiRouteHandler` reads `UiServer` from the fiber context with
  `Effect.withFiber` + `Context.getUnsafe` instead of allocating a service Effect and `flatMap`.
- **Ripple renderer (`ui-platform-ripple`).** `renderWithin` sets the environment and calls the
  component without a wrapper closure; `slotsOf` returns `undefined` for empty slots and builds
  non-empty slot records in a loop; pages with no slots pass their props without copying.
- **React renderer (`ui-platform-react`).** A static `ServerViewRoot` renders the same elements,
  contexts and props as the browser tree without `createViewStore`, `useSyncExternalStore`, `memo`
  or per-level JSON snapshot keys. Server renders share a static `cells` object. `withHeadScript`
  scans bytes directly in a `ReadableStream` and writes the encoded script once instead of decoding,
  concatenating and re-encoding through a `TransformStream`. The React renderer reuses the shared
  payload/template optimizations.
- **Generator invocation.** `uiWork` passes the already-created generator to `runFactory` instead
  of calling the factory a second time.
- **Bundled and minified server output (`ui-vite/src/plugins/efkit-build.ts`).** `ssr.noExternal`
  includes `@efkit/*`, `effect`, `@effect/*` and `ripple`, so the production server inlines the
  Effect and Ripple runtimes instead of resolving hundreds of external ESM modules per cold start.
  The SSR build is minified, shrinking the server bundle from 2.39 MB to 712 KB and compressing the
  inline Ripple stream runtime: `/stream` responses fall from 6,056 to 2,967 bytes (2,390 to 1,413
  gzip). Startup drops from 488/444 ms (Ripple/React) to 94/99 ms.
- **Ripple plugin package-scan cache (`patches/@ripple-ts__vite-plugin@0.6.1.patch`).** The plugin
  now caches parsed package manifests, recursive Ripple-file directory scans and negative
  `hasRippleSource` results. The scan was ~1.05 s of the previous Ripple build; Ripple's production
  build falls from 1.95 s to 783 ms (median of 3), below Next.js and TanStack Start.
- **Client tree-shaking and lazy runtime (`@efkit/ui`, `ui-platform`, `run-answered.ts`).** The
  UI/core packages are marked side-effect-free (server route modules stay explicitly side-effectful)
  and Effect's Stream runtime is imported only when a stream result is seen. Ripple's initial client
  JS drops from 242.6 KB to 235.7 KB; React's from 419.0 KB to 413.8 KB.
- **Client action fast path (`page-environment.ts`, `use-dispatcher.ts`).** When no tracer or
  operation scope is active, `PageEnvironment.run` returns plain Promise work without constructing a
  scoped/spanned Effect program; action schema encoders are cached per action class. Browser action
  RTT improves from 5.0 ms to 4.6 ms (Ripple) and React from 4.7 ms to 4.6 ms.

Risks and semantics checked: the full UI test suites pass on all changed packages (285 tests),
covering cancellation/abort cleanup, scoped request values, streaming, error pages, slot pages,
payload reuse, layout retention, server actions and client navigation. The event-bus change keeps
own properties and parent prototype behavior (event-bus/events tests pass).

## Why Efkit is fastest here

- **No React/RSC flight layer in Ripple.** Ripple renders the HTML directly from the compiled view,
  while React-based candidates either render React on the server or carry an RSC/flight payload and
  hydration runtime. That is the largest single difference on the server routes.
- **Precompiled UI plan and minimal per-request construction.** Routes, layout chains, slot hosts
  and event dispatches are resolved once at startup. A request parses its URL once, runs only the
  handlers that have `handle()`, builds the view with shared empty objects and emits a compact JSON
  payload rather than a framework flight tree.
- **Single response path.** Headers, content type and status are set when the response is created,
  and the stream is handed to Effect HTTP without an extra `AbortController` failure allocation.
- **Small client payload.** Ripple's client bundle is 235.8 KB and Lit's 222.8 KB (versus 280–467 KB
  for the non-Efkit candidates), so less data crosses the wire and hydration starts earlier.
- **Bundled, minified server startup.** Inlining Effect and Ripple into the minified server bundle
  removes most module-resolution work from cold start, making Ripple the fastest starter (88.4 ms),
  followed by React (104.1 ms) and Lit (105.8 ms).

## Startup and build

Startup is the median of three cold starts, each from process spawn to the first `200` response for
`/`, polled every 10 ms. Build time is the median of three production builds (the benchmark script
sets `EFKIT_UI_BENCH_BUILD_RUNS=3`). The table reports the run in `REPORT.md`.

| Framework         | startup ms | build ms |
| ----------------- | ---------: | -------: |
| Efkit UI (Ripple) |       88.4 |      778 |
| Efkit UI (React)  |      104.1 |      567 |
| Efkit UI (Lit)    |      105.8 |      560 |
| Waku              |      145.3 |      448 |
| Vike              |      148.2 |      555 |
| React Router      |      159.2 |      397 |
| Next.js           |      267.0 |      903 |
| TanStack Start    |      408.2 |      596 |

Two changes produce these numbers. Bundling `effect`, `@effect/*` and `ripple` into the minified
server output removes the external module-resolution work that previously dominated startup; the
minified server is 712 KB instead of 2.39 MB. Fixing the Ripple plugin's repeated package-directory
scan removes roughly a second from the Ripple build. Ripple has the fastest startup; its build
is faster than Next.js and slower than the other candidates.
The benchmark apps use the same `@efkit/vite` plugin as user applications, so these numbers include
the framework defaults rather than benchmark-only configuration.

## Remaining hypotheses

1. **Client JavaScript floor.** Effect is still 109.5 KB (46%) of Ripple's 235.8 KB initial bundle,
   mostly Schema AST and the Effect runtime used by action classes and page environments. Further
   reduction needs route-level code splitting or a lazy action-class/encoder design so pages without
   actions do not load Schema up front; the size cap is a reference, not a limit.
2. **Server-action round trip.** Ripple's 4.2 ms browser action RTT is ahead of Next.js, React
   Router and Waku but trails TanStack Start (2.9 ms) and Vike (3.3 ms). Further wins would come
   from reducing RPC framing work or deferring action-class encoding/setup.
3. **Hydration interaction.** Ripple's 36.6 ms is within 1.1 ms of Lit (35.5 ms) and Vike (36.0 ms)
   while shipping 235.8 KB versus Vike's 306.2 KB. The remaining gap is client runtime boot work; code splitting the
   initial entry is the main lever.
4. **React runtime cost.** Efkit React and Lit follow Ripple; React's remaining cost is React DOM server
   rendering (`writeChunk`, element/attribute serialization) rather than the Efkit platform. Ripple
   is the fastest runtime choice for this workload.
5. **Streaming load row.** `/stream` throughput is bounded by the fixed 100 ms late region; keep
   using shell/completion timings and non-streaming routes for server-cost comparisons.
