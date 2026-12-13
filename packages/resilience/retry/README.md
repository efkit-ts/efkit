# @efkit/retry

[![npm](https://img.shields.io/npm/v/@efkit/retry/alpha)](https://www.npmjs.com/package/@efkit/retry)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/resilience/retry)

Opt-in retries for Promise- and Effect-returning functions. Retry is a separate capability:
core resolves the method's dependency, but does not choose which errors to retry.

```ts
import { Module, serviceKey, UseLayer, createToken } from "@efkit/core";
import { Retry, RetryPolicy, UseRetry } from "@efkit/retry";

const RemoteRead = Symbol("remote-read");
const MaxAttempts = createToken<number>("max-attempts");
class TemporaryFailure extends Error {}

class Directory {
  @Retry(RemoteRead, { attempts: 2 })
  async lookup(id: string) {
    return readDirectoryEntry(id); // application-supplied, idempotent read
  }
}

@Module()
@UseLayer(MaxAttempts, 3)
@UseRetry({ name: RemoteRead }, function* () {
  const attempts = yield* serviceKey(MaxAttempts);
  return {
    attempts,
    backoff: (attempt) => 100 * 2 ** (attempt - 1),
    failPolicy: (error) =>
      error instanceof TemporaryFailure ? RetryPolicy.Retry : RetryPolicy.Fail,
  };
})
@UseLayer(Directory)
class DirectoryModule {}
```

`attempts` counts the initial call: `1` means no retry. `backoff` receives the number of the
failed attempt (first failure = `1`) and returns milliseconds; the default is no delay.
`failPolicy` receives the original rejection or typed Effect failure. Without it, eligible
failures are retried up to the limit. The final failure propagates. For Effects the retry
schedule runs on the caller's fiber and clock; a defect or cancellation isn't an ordinary
retryable failure.

`@UseRetry({ name }, options)` takes a string or symbol name and the policy options: a value,
or a generator that reads what it needs with `yield* serviceKey(token)`. It registers a normal
`UseLayer` provider, so provider visibility, duplicate-name checks, and application isolation
apply. `@Retry` takes
partial overrides and preserves the method's arguments, receiver and return kind. Use it on
public instance methods of DI-constructed classes, after construction. It does not decorate
static methods, private `#` methods, or manually constructed instances.

`@Retry` composes with `@Cacheable` in either order. When retry wraps cache, it
can retry cache failures; when cache wraps retry, only the loader is retried.

For a free function or an unmanaged instance, pass the policy explicitly:

```ts
import { retry } from "@efkit/retry";
import { Effect } from "effect";

const promise = retry({ attempts: 2 }, () => fetchDirectoryEntry("42"));
const effect = retry({ attempts: 2 }, () => Effect.tryPromise(() => fetchDirectoryEntry("42")));
```

Pass a function that **starts fresh work**, not a previously rejected Promise. An `async`
function converts synchronous throws into rejections; for a synchronous operation use
`Effect.try` to make the failure retryable. Retry does not cancel an in-flight Promise.
Wrap writes only when they are idempotent or deduplicated. Messaging does not implicitly
retry a delivered record; decorated work uses only its registered retry policy.
Broker redelivery remains separate and can still repeat completed business work.
