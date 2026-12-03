# @effex/retry

Opt-in retries for Promise- and Effect-returning functions. Retry is a separate capability:
core resolves the method's dependency, but does not choose which errors to retry.

```ts
import { Module, UseLayer, createToken } from "@effex/core";
import { Retry, RetryPolicy, UseRetry } from "@effex/retry";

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
@UseRetry({
  name: RemoteRead,
  inject: [MaxAttempts],
  useFactory: (attempts: number) => ({
    attempts,
    backoff: (attempt) => 100 * 2 ** (attempt - 1),
    failPolicy: (error) =>
      error instanceof TemporaryFailure ? RetryPolicy.Retry : RetryPolicy.Fail,
  }),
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

`@UseRetry` accepts a string or symbol name and registers a normal `UseLayer` factory: normal
provider visibility, duplicate-name checks, and application isolation apply. `@Retry` takes
partial overrides and preserves the method's arguments, receiver and return kind. Use it on
public instance methods of DI-constructed classes, after construction. It does not decorate
static methods, private `#` methods, or manually constructed instances.

`@Retry` composes with `@Cacheable` in either order. When retry wraps cache, it
can retry cache failures; when cache wraps retry, only the loader is retried.

For a free function or an unmanaged instance, pass the policy explicitly:

```ts
import { retry } from "@effex/retry";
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
