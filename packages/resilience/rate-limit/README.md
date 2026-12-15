# @efkit/rate-limit

[![npm](https://img.shields.io/npm/v/@efkit/rate-limit/alpha)](https://www.npmjs.com/package/@efkit/rate-limit)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/resilience/rate-limit)

Handler-attached middleware consumes a token from Effect's `RateLimiter` before
an event handler runs. The limiter uses Effect's unstable persistence API.

```ts
import type { HttpEventContext } from "@efkit/http";
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { Get, HttpRequestLifecycle, UseHttp } from "@efkit/http";
import { RateLimit, rateLimitPolicy, UseRateLimit, UseRateLimiter } from "@efkit/rate-limit";
import { HttpServerResponse } from "effect/http";

class Settings {
  readonly ordersPerMinute = 60;
}

const Orders = rateLimitPolicy<HttpEventContext>("orders", HttpRequestLifecycle);

@Get("/orders")
@RateLimit(Orders)
class ListOrders {
  handle() {
    return HttpServerResponse.jsonUnsafe([]);
  }
}

@Module()
@UseLayer(Settings)
@UseRateLimiter()
@UseRateLimit(Orders, function* () {
  const settings = yield* serviceKey(Settings);
  return {
    limit: settings.ordersPerMinute,
    windowMs: 60_000,
    key: (context: HttpEventContext) => context.event.subject,
  };
})
@UseHttp({ handlers: [ListOrders] })
class OrdersModule {}
```

Create each policy once at module scope. `UseRateLimit` provides its quota in
the declaring module; ordinary module visibility determines whether a handler
can use it. A quota can be a static object or a generator that reads what it
needs with `yield* serviceKey(token)`; an async generator may await. The
limiter service must also be visible: use
`UseRateLimiter()` for Effect's in-memory store or pass an Effect
`RateLimiterStore` layer to share a different store. Supply any requirements
of that layer in the application environment.

`@RateLimit` also accepts a static `{ lifecycle, namespace, limit, windowMs,
key, stage? }` value. `limit` must be a positive safe integer, `windowMs` must
be finite and at least one, and `key(context)` must return a non-empty string.
The namespace and key form the shared bucket identity. Handlers using the same
policy share buckets; multiple distinct policies on one handler are each
charged. Only decorated handlers are limited.

The default stage is the lifecycle's first before stage; `stage` may select a
later before stage. The hook uses `EventPriority.FIRST`; equal-priority hooks
retain normal event ordering. HTTP uses `HttpRequestLifecycle`, RPC uses
`RpcLifecycle`, messaging uses `MessageLifecycle`, and tasks use
`TaskLifecycle`.

Exhaustion and store failures propagate as Effect `RateLimiterError` values.
Invalid keys fail the event with `TypeError`. Nothing is refunded after a
later failure. Register an application error handler to choose a transport
response; the middleware does not map statuses automatically. Without one,
HTTP exhaustion returns 500; an application handler can return 429 and
`Retry-After`. A handled 429 retains configured CORS headers. Routed HTTP
handlers are charged; misses, static files and manual routes are not. tRPC
reports exhaustion as `INTERNAL_SERVER_ERROR`, JSON-RPC as `-32603 Internal error`,
and gRPC as `INTERNAL`. Messaging deliveries and in-process tasks follow their
normal failure paths.
