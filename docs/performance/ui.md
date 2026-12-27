# UI framework SSR comparison

> For maintainers comparing Efkit UI with React frameworks. Kind: reference.

This document compares Efkit UI's Ripple and React runtimes with Next.js, React Router, Waku,
TanStack Start and Vike on the same production SSR workload. The executable suite, raw tables and
per-check details live in [apps/ui-benchmark](../../apps/ui-benchmark/README.md) and its generated
[REPORT.md](../../apps/ui-benchmark/REPORT.md). The SSR metric hierarchy is in
[ssr.md](./ssr.md); run `pnpm benchmark:ui` to reproduce.

## Position

Efkit UI (Ripple) is the fastest candidate on every non-streaming route in the comparison (median of
three 1200 ms rounds at concurrency 8):

| Route                        | Efkit Ripple | Efkit React |       Next.js |  React Router |          Waku | TanStack Start |        Vike |
| ---------------------------- | -----------: | ----------: | ------------: | ------------: | ------------: | -------------: | ----------: |
| `/` ops/s                    |       15,733 |      11,688 |         2,045 |         5,871 |         3,317 |         10,370 |       4,410 |
| `/users?filter=London` ops/s |       15,220 |      10,176 |         1,988 |         5,255 |         3,314 |          8,054 |       3,975 |
| `/users/2` ops/s             |       15,554 |      11,478 |         1,967 |         5,541 |         3,264 |          8,705 |       4,166 |
| CPU µs/op (home)             |        120.8 |       174.6 |         899.8 |         346.7 |         523.7 |          202.9 |       462.4 |
| HTML bytes (home, gzip)      |  1,144 (592) | 1,062 (567) | 5,555 (1,689) | 5,213 (1,966) | 5,276 (1,978) |  2,603 (1,303) | 1,624 (676) |

Efkit UI (React) is second on all three routes and also uses less CPU per document than every
non-Efkit candidate. The Ripple runtime removes React's server-render and flight work; the shared
Efkit platform keeps layout/page loads, payload construction and response writing small.

The browser numbers show the same shape for delivery: Ripple ships 242.6 KB of JavaScript and
1.1 KB of HTML on `/`, the smallest payload in the set. Time to hydration-driven interaction is
35.6 ms for Ripple, 33.7 ms for Vike, 38.6 ms for React Router, 41.1 ms for TanStack Start,
43.3 ms for Next.js, 43.7 ms for Waku and 48.9 ms for Efkit React. First contentful paint and LCP
are 20–28 ms across candidates and TTFB is 1.0–2.0 ms on loopback. Client-side navigation from `/`
to `/users` takes 70.8 ms on Ripple (66.4 ms on Efkit React, 87.3–92.8 ms on the rest).

Streaming is comparable across candidates: every framework sends the `/stream` shell in 1.4–4.2 ms
and completes after the fixed 100 ms late region at 102.1–105.7 ms. The `/stream` load row is
latency-bound (75–78 ops/s at 8 lanes), so the probe table in `REPORT.md` is the meaningful
streaming comparison.

Server-action round trips in the browser are 5.0 ms (Ripple), 4.7 ms (React), 5.3 ms (Next.js),
5.8 ms (React Router), 2.6 ms (Waku), 3.2 ms (TanStack Start) and 3.3 ms (Vike). Action behavior is
verified across all candidates; wire formats and client runtimes differ.

Cold startup is 132.7 ms (Ripple), 103.2 ms (React), 260.1 ms (Next.js), 211.9 ms (React Router),
149.4 ms (Waku), 417.9 ms (TanStack Start) and 180.1 ms (Vike). Build time is 1.95 s for Ripple,
0.57 s for React, 0.95 s for Next.js, 0.53 s for React Router, 0.50 s for Waku, 0.62 s for TanStack
Start and 0.54 s for Vike. Efkit trades a slower Ripple production build for the fastest cold start;
see [Startup and build](#startup-and-build).

## Feature parity

All seven candidates pass the same 10-check feature audit against their production builds:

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

| Bundle         |    Total | Composition                                                                                                                                                                                         |
| -------------- | -------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Efkit Ripple   | 242.6 KB | Effect 109.9 KB (45.3%), Ripple runtime 38.1 KB (15.7%), Efkit core 37.8 KB (15.6%), UI platform 20.2 KB (8.3%), devalue 10.8 KB (4.5%), UI packages and app ~15 KB, remaining runtime glue.        |
| Efkit React    | 419.0 KB | React DOM 206.3 KB, React 8.1 KB, scheduler 3.5 KB (~218 KB total), Effect 109.9 KB, Efkit core 37.8 KB, UI platform 20.2 KB, devalue 10.8 KB, React UI adapter 4.9 KB, UI packages and app ~15 KB. |
| Waku           | 280.5 KB | React stack (~218 KB) plus Waku's client/RSC runtime and route code.                                                                                                                                |
| Vike           | 306.2 KB | React stack (~218 KB) plus vike-react/vike client runtime and route code.                                                                                                                           |
| TanStack Start | 351.0 KB | React stack (~218 KB) plus TanStack Router/Start client runtime and route code.                                                                                                                     |
| React Router   | 364.2 KB | React stack (~218 KB) plus React Router client runtime, route modules and data helpers.                                                                                                             |
| Next.js        | 467.4 KB | React stack (~218 KB) plus App Router/RSC client runtime, router chunks and Turbopack runtime.                                                                                                      |

Efkit React is larger than Waku and Vike because it ships Effect and Efkit's core/platform (~160 KB)
in the browser; it is smaller than Next.js, React Router and TanStack Start because their
router/RSC client runtimes are larger than Effect plus the Efkit runtime. Efkit Ripple replaces the
React stack (~218 KB) with the Ripple runtime (~38 KB), which is why it has the smallest JS total.
There are no benchmark stylesheets, so CSS bytes are 0 for every candidate.

## Optimization record

The baseline below is the first benchmark pass (1 round, 600 ms window, 200 ms warmup); the current
numbers are the 3-round run in `REPORT.md` (1200 ms window, 400 ms warmup, 5 browser runs). Settings
differ, so the comparison is directional rather than a paired statistical test; the profile evidence
and the same-workload 2-round intermediate run showed the same direction.

| Route / runtime                 | Baseline ops/s | Current ops/s | Baseline CPU µs/op | Current CPU µs/op |
| ------------------------------- | -------------: | ------------: | -----------------: | ----------------: |
| `/` — Ripple                    |         11,293 |        15,733 |             182.84 |            120.84 |
| `/` — React                     |          7,979 |        11,688 |             268.75 |            174.58 |
| `/users?filter=London` — Ripple |         12,877 |        15,220 |             164.25 |            121.45 |
| `/users?filter=London` — React  |          8,180 |        10,176 |             258.39 |            188.68 |
| `/users/2` — Ripple             |         13,405 |        15,554 |             134.11 |            119.90 |
| `/users/2` — React              |          9,673 |        11,478 |             189.33 |            164.01 |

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
- **Bundled server dependencies (`ui-vite/src/plugins/efkit-build.ts`).** `ssr.noExternal` now
  includes `effect` and `@effect/*` as well as `@efkit/*`, so the production server inlines Effect
  instead of resolving and loading hundreds of external ESM modules on every cold start. Cold
  startup dropped from 488/444 ms (Ripple/React) to 133/103 ms; production build time rose from
  1.23/0.44 s to 1.95/0.57 s.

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
- **Small client payload.** Ripple's client bundle is 242.6 KB (versus 280–467 KB for the others) and
  its HTML is 1.1–1.9 KB (versus 1.1–7.3 KB), so less data crosses the wire and hydration starts
  earlier.
- **Bundled server startup.** Inlining Effect into the server bundle removes most module-resolution
  work from cold start, making Efkit React the fastest starter (103 ms) and Ripple second (133 ms).

## Startup and build

Startup is one cold process spawn to the first `200` response for `/`, polled every 10 ms. Build time
is the wall time of one production build. Both are single samples, so small differences between
candidates are noise; the table reports the run in `REPORT.md`.

| Framework         | startup ms | build ms |
| ----------------- | ---------: | -------: |
| Efkit UI (React)  |      103.2 |      571 |
| Efkit UI (Ripple) |      132.7 |    1,954 |
| Waku              |      149.4 |      495 |
| Vike              |      180.1 |      539 |
| React Router      |      211.9 |      526 |
| Next.js           |      260.1 |      954 |
| TanStack Start    |      417.9 |      624 |

Bundling `effect` and `@effect/*` into the server output is the startup optimization. Before it,
Ripple/React started in 488/444 ms because Node spent most of startup resolving and loading external
Effect modules; the CPU profile of a cold Ripple start was dominated by ESM module loading. After
bundling, the server is one larger file (about 2.3 MB for the benchmark app), and startup falls to
103–133 ms. The cost is build time: Rolldown must bundle Effect's module graph, adding roughly 0.7 s
to the Ripple build and 0.15 s to the React build. Ripple's build is now the slowest in the set, but
it remains under two seconds in absolute terms; the default favors runtime startup. The benchmark's
own server apps are built from the same `@efkit/vite` plugin as user applications, so these numbers
include the framework default rather than benchmark-only configuration.

## Remaining hypotheses

1. **Build time tradeoff.** Ripple's 1.95 s build is now the slowest, driven by bundling Effect plus
   Ripple's `.tsrx` compilation. If build latency matters more than cold startup for a deployment,
   externalizing Effect again is the lever; the current default favors startup. Caching the bundled
   Effect graph across builds would be the way to keep both.
2. **Server-action round trip.** Ripple's 5.0 ms browser action RTT trails Waku (2.6 ms), TanStack
   Start (3.2 ms) and Vike (3.3 ms), while React is 4.7 ms. The browser `PageEnvironment.run` always
   builds a scoped, spanned Effect and runs it through `Effect.runPromise`; a tracing-preserving
   fast path for plain Promise work could remove Effect setup from the common action path.
3. **Hydration interaction.** Ripple's 35.6 ms is second to Vike's 33.7 ms while shipping 242.6 KB
   of JavaScript versus 306.2 KB for Vike. Ripple's client entry is already smaller than every
   candidate's; the remaining gap is runtime boot work rather than transfer size.
4. **React runtime cost.** Efkit React is second overall; its remaining cost is React DOM server
   rendering (`writeChunk`, element/attribute serialization) rather than the Efkit platform. Ripple
   is the fastest runtime choice for this workload.
5. **Streaming load row.** `/stream` throughput is bounded by the fixed 100 ms late region; keep
   using shell/completion timings and non-streaming routes for server-cost comparisons.
