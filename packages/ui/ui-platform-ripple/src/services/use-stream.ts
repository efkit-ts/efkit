import type { Tracked } from "ripple";
import { effect, track } from "ripple";

export interface StreamState<T> {
  readonly value: T;
  readonly error: unknown;
}

export interface UseStreamOptions<Initial> {
  readonly initial: Initial;
  readonly deps?: () => readonly unknown[];
}

type Source<StreamValue> = (
  signal: AbortSignal,
) => AsyncIterable<StreamValue> | PromiseLike<AsyncIterable<StreamValue>>;

const stopped = Symbol("stream stopped");

/** Follows an async iterable and reruns it when tracked dependencies change. */
export function useStream<StreamValue, Initial = StreamValue>(
  source: Source<StreamValue>,
  options: UseStreamOptions<Initial>,
): StreamState<StreamValue | Initial> {
  const current: Tracked<{ readonly value: StreamValue | Initial }> = track({
    value: options.initial,
  });
  const error: Tracked<unknown> = track<unknown>(undefined);

  effect(() => {
    options.deps?.();
    current.value = { value: options.initial };
    error.value = undefined;

    const abort = new AbortController();
    let iterator: AsyncIterator<StreamValue> | undefined;
    const onAbort = new Promise<typeof stopped>((resolve) => {
      abort.signal.addEventListener("abort", () => resolve(stopped), { once: true });
    });

    void (async () => {
      try {
        const iterable = await source(abort.signal);
        iterator = iterable[Symbol.asyncIterator]();
        if (abort.signal.aborted) {
          const closing = iterator.return?.();
          iterator = undefined;
          await closing;
          return;
        }
        for (;;) {
          const next = await Promise.race([iterator.next(), onAbort]);
          if (next === stopped || abort.signal.aborted) {
            return;
          }
          if (next.done) {
            iterator = undefined;
            return;
          }
          current.value = { value: next.value };
        }
      } catch (cause) {
        if (!abort.signal.aborted) {
          error.value = cause;
        }
      }
    })();

    return () => {
      abort.abort();
      try {
        const closing = iterator?.return?.();
        if (closing) {
          void Promise.resolve(closing).catch((cause) => {
            error.value = cause;
          });
        }
      } catch (cause) {
        error.value = cause;
      }
    };
  });

  return {
    get value() {
      return current.value.value;
    },
    get error() {
      return error.value;
    },
  };
}
