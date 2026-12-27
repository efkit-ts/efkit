# UI framework SSR benchmark

Compare Efkit UI with the latest versions of Next.js, React Router, Waku, TanStack Start and Vike on the same production SSR workload. The suite verifies feature parity before timing and writes the report to [REPORT.md](./REPORT.md).

## What is compared

Every framework implements the same observable routes and DOM markers:

| Route        | Workload                                                                                            |
| ------------ | --------------------------------------------------------------------------------------------------- |
| `/`          | Root layout with layout state, page data and a title                                                |
| `/users`     | Root + users layouts, query filter (`?filter=London`) and a 20-user list                            |
| `/users/:id` | The same layouts with a dynamic parameter and user detail data                                      |
| `/stream`    | A shell rendered immediately and a 100 ms late region resolved inside a streaming boundary          |
| `/action`    | A hydrated client button calls a server action that increments server state; reloads see the result |
| `/error`     | A server failure answered with status 500 and a custom error page                                   |
| `/missing`   | An unmatched route answered with status 404 and a custom error page                                 |

The feature audit verifies server HTML, head metadata (charset, viewport, title), nested layouts, query filtering, dynamic params, 404/500 pages, streaming order (shell before the 100 ms late region), hydration, client navigation with layout-state retention, server-action DOM updates without reload, and server-state persistence across reload. All eight candidates currently pass all 10 checks.

## Frameworks and versions

Versions are pinned in `apps/ui-benchmark/package.json`:

- Efkit UI (Ripple, React and Lit runtimes, workspace packages)
- Next.js 16.5.3 (App Router, forced dynamic rendering)
- React Router 8.5.5 (framework mode, route loaders/actions, deferred `Await`)
- Waku 1.0.0-rc.8 (React Server Components and inline server functions)
- TanStack Start 1.170.3 (`createServerFn` and deferred `Await`)
- Vike 0.5.1 with `vike-react` 0.6.35 and a Hono server entry

Each framework uses its production build and its idiomatic server-action mechanism. Waku uses an inline `"use server"` function; Next.js uses a Server Action; React Router uses a route `action`; TanStack Start uses `createServerFn`; Vike uses a Hono API route because Vike core has no server-action primitive; Efkit UI uses `@Action` and `useDispatcher`.

## Run

From the workspace root:

```sh
pnpm install --frozen-lockfile
pnpm benchmark:ui
```

Or run the stages directly:

```sh
pnpm --filter @efkit/ui-benchmark build
pnpm --filter @efkit/ui-benchmark test   # feature parity only
pnpm --filter @efkit/ui-benchmark bench  # feature parity + benchmark, writes REPORT.md
```

Useful options after building the suite (`node apps/ui-benchmark/dist/suite/run.js`):

- `--verify` or `--bench` (combine both with `--verify --bench`)
- `--frameworks=efkit-ripple,efkit-react,efkit-lit,next,...`
- `--rounds=3`, `--concurrency=8`, `--warmup=400`, `--duration=1200`
- `--browser-runs=5`, `--stream-runs=5`
- `--build` builds the framework apps before starting
- `EFKIT_UI_BENCH_BUILD_RUNS=3` records a median of three production builds (the root `benchmark:ui` script sets it)

## Method

- Production builds only; servers run as separate processes on loopback.
- Load samples use Node.js `node:http` keep-alive, 8 closed-loop lanes, a warmup and a measured window; rounds rotate candidate order.
- Server CPU is the server process tree's user+system CPU time sampled from `ps`; memory is process-tree RSS.
- Streaming probes measure the first body chunk, the first chunk carrying the shell, and the complete response for `/stream`.
- Browser metrics use headless system Chrome through Playwright in a fresh context per run: TTFB, FCP, LCP, time to interactive hydration, client navigation time, server-action round trip, HTML/JS/CSS bytes and request count. Byte totals are uncompressed response bodies loaded for `/` plus the client navigation to `/users`.
- Cold startup is the median of three cold starts from process spawn to the first 200 response for `/` (polled every 10 ms); build time is the median of the recorded production builds.

All numbers are synthetic loopback results from one machine, not whole-application capacity estimates. The feature suite verifies equivalent observable behavior; it does not claim identical error markup, middleware internals or server-action wire formats.
