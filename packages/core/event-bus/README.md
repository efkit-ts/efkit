# @efkit/event-bus

[![npm](https://img.shields.io/npm/v/@efkit/event-bus/alpha)](https://www.npmjs.com/package/@efkit/event-bus)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/core/event-bus)

The standalone, browser-safe event bus engine: dispatch, event matching,
lifecycle execution, middleware hooks, error routes, execution budgets and
stop/drain/close. It needs no `EventModule`, application or module graph.

```ts
import { createBus, Middleware, On, OnStage, type EventLifecycle } from "@efkit/event-bus";

const Lifecycle = { before: ["validate"], after: ["result"] } as const satisfies EventLifecycle;

@Middleware()
class Trace {
  @OnStage(Lifecycle, "validate")
  before() {
    // runs before the handler
  }
}

@On("orders:place")
class PlaceOrder {
  handle(context: { input: unknown }) {
    return context.input;
  }
}

const bus = createBus(Lifecycle, { handlers: [PlaceOrder], middleware: [Trace] });
await bus.dispatch("orders:place");
await bus.close();
```

- `createBus(lifecycle, options)` builds a bus from decorated handler and
  middleware classes, error handlers and an optional timeout. Each bus owns the
  handler and middleware instances it creates.
- `buildEventBus(plan, instances)` builds a bus from a precomputed route plan
  and resolved instances, as `@efkit/events` does for `EventModule`.
- `createLifecycleRunner()` returns the `LifecycleRunner` used when `createBus`
  is not given one.
- `EventBus` owns dispatch, matching, lifecycle execution, error dispatch,
  execution budgets and stop/drain/close. `EventBus` is in-process only.
- `On`, `OnError`, `OnStage`, `Middleware`, `eventMetadata`, `eventName`,
  `parseEventPattern`, `patternGroup`, `eventPrefix`, `EventPriority` and
  `EventTimeoutError` are the shared decorators, metadata and helpers.
  `AnyLifecycle` lets an `@OnStage` hook run in every before or after stage of
  the bus lifecycle.
- `@efkit/events` re-exports the compatibility surface and adds `EventModule`,
  route planning, `Dispatcher`, the CloudEvents codec and transport helpers.
- `@efkit/ui` exports `createEventBus(lifecycle, options)`, which delegates to
  `createBus`, for UI frameworks and the UI HTTP client.

The package imports only `@efkit/core` and `effect`; it has no Node runtime
dependency and is marked `efkit.browser: true`.
