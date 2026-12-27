# SSR frontend performance metrics

> For agents and contributors measuring SSR UI performance. Kind: reference.

SSR performance is the time and work needed for a user to receive useful HTML and then interact with
the page. Server render throughput is a diagnostic, not the goal.

## The meaningful metric

Measure the user-visible navigation from request to hydration and first interaction, with server
CPU, payload and latency distributions recorded alongside it:

1. **Response and content:** TTFB, FCP and LCP.
2. **Streaming:** time to the first HTML chunk, time to the page shell, time to each streamed level
   and time to stream completion.
3. **Hydration and interaction:** time from navigation to hydration complete, and INP after
   hydration. Long tasks and total blocking time explain hydration cost in the lab.
4. **Server cost at the same workload:** CPU time per document, p50/p95/p99 latency, memory per
   concurrent request and throughput at a latency SLO.
5. **Delivery cost:** HTML bytes, inline hydration payload bytes, JavaScript/CSS bytes, request
   count and data loads avoided by cache reuse.

A change is a performance win when it improves the primary user-visible metric, or reduces server
cost or payload without regressing user-visible latency, tail latency, correctness or streaming
behavior. A raw render-throughput gain that is invisible after hydration is not an SSR win.

## Metric hierarchy

| Layer                     | Metric                                                                            | Why it matters                                                                           | How to read it                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| User experience (primary) | TTFB, FCP, LCP                                                                    | Measures when the document and main content become visible.                              | Report median and p95 from a production build in a real browser; keep network throttling and cache state fixed. |
| Streaming                 | First byte, shell flush, level/slot flush, stream end                             | Shows whether slow data blocks the shell or only its own region.                         | Record timestamps per response chunk/level; do not collapse them into total document time.                      |
| Hydration                 | Hydration start/end, time to first interaction, INP                               | SSR HTML is not interactive until the client runtime attaches.                           | Use browser performance marks and real interactions; measure the client bundle, not only server output.         |
| Server request path       | CPU time/document, wall p50/p95/p99, throughput at SLO                            | Separates framework work from network and browser work, and exposes event-loop/GC tails. | Profile the complete request path; report concurrent load and CPU time, not only requests/second at saturation. |
| Memory                    | Peak RSS, allocations/GC per document, memory per concurrent render               | SSR holds page, layout, slot, payload and renderer state concurrently.                   | Measure under the same concurrency as latency; watch leaks across repeated requests and aborted streams.        |
| Payload/network           | HTML bytes, hydration payload bytes, JS/CSS bytes, requests, reused/skipped loads | Large payloads or extra data loads can erase server CPU savings.                         | Compare wire bytes and data-load counts for the same route and cache state.                                     |
| Operational               | Cold startup, build time, output size                                             | Important for deployment and autoscaling, but separate from per-request speed.           | Report separately; never mix cold startup with warmed request latency.                                          |

## SSR-specific measurement points

For Efkit UI, the request path is more than the renderer call. In
[render-page.ts](../../packages/ui/ui-platform/src/services/render-page.ts) it includes route
matching and decoding, layout/page/slot `handle()` loads, payload construction, optional `have`
reuse, streaming and error-page fallback. [stream-page.ts](../../packages/ui/ui-platform/src/lib/stream-page.ts)
streams the shell and later levels; a slow slot should be visible as a late flush, not hidden in an
average. The client renders from the payload produced by
[render-page.ts](../../packages/ui/ui-platform/src/services/render-page.ts); measure its size and
hydration work as part of the same workload.

Record these phases for a representative route:

- Route match and `Route` schema decode.
- Layout, page and slot loads (including whether they ran in parallel or formed a waterfall).
- Loads skipped by `x-efkit-have` / ETag reuse from
  [read-have.ts](../../packages/ui/ui-platform/src/lib/read-have.ts) and
  [reuse-header.ts](../../packages/ui/ui-platform/src/lib/reuse-header.ts).
- Renderer work to shell and to completion, and bytes written per streamed level.
- Hydration start/end and first interaction in the browser.
- Server CPU time, heap/RSS and concurrent request count for the same run.

## Metrics that mislead

- **Isolated SSR renders/second** with no browser, hydration or network: useful only as a microbenchmark
  of one function; not a framework SSR result.
- **Maximum throughput at saturation** with unbounded latency: report throughput at a stated p95/p99
  latency SLO instead.
- **Average latency only:** SSR tails come from slow data loads, streaming stalls, GC and event-loop
  contention; report p50/p95/p99 and the slowest level.
- **Server-only time:** omitting hydration, client JS and payload transfer can reverse the ranking of
  two implementations.
- **Unequal workloads:** comparing streaming with non-streaming, cached with uncached, or different
  middleware/validation/features proves nothing about the framework. Keep feature parity and report
  it beside the numbers.
- **Development builds or cold-start runs mixed into steady-state results:** use a production build,
  warm up, then measure warmed requests; keep startup in its own table.

## Recommended SSR benchmark protocol

1. Use production builds and representative pages: static content, data-driven page, nested
   layouts/slots, streamed slow region, error page and a browser-rendered payload request.
2. Define the workload once: routes, data fixtures, cache state, concurrency, validation,
   middleware, streaming and error handling must match across candidates.
3. Measure end to end in a real browser for TTFB, FCP, LCP, hydration and INP; capture server CPU,
   wall-time percentiles, memory and payload bytes in the same run.
4. Warm up, run repeated/interleaved samples and report median plus p95/p99. Label synthetic loopback
   numbers and do not present them as whole-application speedups.
5. Keep separate tables for browser/user metrics, server request cost, payload/data reuse, and cold
   startup/build cost.

The general change workflow is in [performance.md](../performance.md); HTTP benchmark results are in
[baseline.md](./baseline.md) and [analysis.md](./analysis.md).
