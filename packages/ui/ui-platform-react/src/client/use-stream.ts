import { useEffect, useRef, useState } from "react";

export interface StreamState<T> {
  readonly value: T;
  readonly error: unknown;
}

export interface UseStreamOptions<Initial> {
  readonly initial: Initial;
  readonly deps?: readonly unknown[];
}

type Source<StreamValue> = (
  signal: AbortSignal,
) => AsyncIterable<StreamValue> | PromiseLike<AsyncIterable<StreamValue>>;

const stopped = Symbol("stream stopped");

/** Follows an async iterable after the first render and stops it when its dependencies change. */
export function useStream<StreamValue, Initial = StreamValue>(
  source: Source<StreamValue>,
  options: UseStreamOptions<Initial>,
): StreamState<StreamValue | Initial> {
  const [value, setValue] = useState<StreamValue | Initial>(() => options.initial);
  const [error, setError] = useState<unknown>();
  const sourceRef = useRef(source);
  sourceRef.current = source;

  useEffect(() => {
    const abort = new AbortController();
    let iterator: AsyncIterator<StreamValue> | undefined;
    setValue(() => options.initial);
    setError(undefined);

    const onAbort = new Promise<typeof stopped>((resolve) => {
      abort.signal.addEventListener("abort", () => resolve(stopped), { once: true });
    });

    void (async () => {
      try {
        const iterable = await sourceRef.current(abort.signal);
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
          setValue(() => next.value);
        }
      } catch (cause) {
        if (!abort.signal.aborted) {
          setError(() => cause);
        }
      }
    })();

    return () => {
      abort.abort();
      try {
        const closing = iterator?.return?.();
        if (closing) {
          void Promise.resolve(closing).catch((cause) => setError(() => cause));
        }
      } catch (cause) {
        setError(() => cause);
      }
    };
  }, [options.initial, ...(options.deps ?? [])]);

  return { value, error };
}
