import type { LevelHost } from "../types/level.js";
import { EfkitController } from "../services/efkit-controller.js";

export interface StreamState<T> {
  readonly value: T;
  readonly error: unknown;
}

export interface UseStreamOptions<Initial> {
  readonly initial: () => Initial;
  readonly deps?: () => readonly unknown[];
}

type Source<StreamValue> = (
  signal: AbortSignal,
) => AsyncIterable<StreamValue> | PromiseLike<AsyncIterable<StreamValue>>;

const stopped = Symbol("stream stopped");

/** Follows an async iterable for a Lit host, restarting when its dependencies change. */
export function useStream<StreamValue, Initial = StreamValue>(
  host: LevelHost,
  source: Source<StreamValue>,
  options: UseStreamOptions<Initial>,
): StreamState<StreamValue | Initial> {
  class StreamController extends EfkitController implements StreamState<StreamValue | Initial> {
    #value!: StreamValue | Initial;
    #initialized = false;
    #error: unknown = undefined;
    #dependencies: readonly unknown[] | undefined;
    #abort: AbortController | undefined;
    #iterator: AsyncIterator<StreamValue> | undefined;
    #connected = false;

    constructor() {
      super(host);
    }

    get value(): StreamValue | Initial {
      if (!this.#initialized) {
        this.#value = options.initial();
        this.#initialized = true;
      }
      return this.#value;
    }

    get error(): unknown {
      return this.#error;
    }

    hostConnected(): void {
      this.#connected = true;
      this.#start();
    }

    hostDisconnected(): void {
      this.#connected = false;
      this.#stop();
    }

    hostUpdate(): void {
      if (this.#connected && this.#changed()) {
        this.#start();
      }
    }

    #changed(): boolean {
      const dependencies = options.deps?.() ?? [];
      const previous = this.#dependencies;
      this.#dependencies = dependencies;
      return (
        previous !== undefined &&
        (previous.length !== dependencies.length ||
          previous.some((dependency, index) => !Object.is(dependency, dependencies[index])))
      );
    }

    #start(): void {
      this.#stop();
      this.#value = options.initial();
      this.#initialized = true;
      this.#error = undefined;
      this.#dependencies = options.deps?.() ?? [];
      this.host.requestUpdate();

      const abort = (this.#abort = new AbortController());
      const onAbort = new Promise<typeof stopped>((resolve) => {
        abort.signal.addEventListener("abort", () => resolve(stopped), { once: true });
      });

      void (async () => {
        try {
          const iterable = await source(abort.signal);
          const iterator = iterable[Symbol.asyncIterator]();
          if (abort.signal.aborted) {
            await iterator.return?.();
            return;
          }
          this.#iterator = iterator;
          for (;;) {
            const next = await Promise.race([iterator.next(), onAbort]);
            if (next === stopped || abort.signal.aborted) {
              return;
            }
            if (next.done) {
              if (this.#iterator === iterator) {
                this.#iterator = undefined;
              }
              return;
            }
            this.#value = next.value;
            this.host.requestUpdate();
          }
        } catch (cause) {
          if (!abort.signal.aborted) {
            this.#error = cause;
            this.host.requestUpdate();
          }
        }
      })();
    }

    #stop(): void {
      this.#abort?.abort();
      this.#abort = undefined;
      const iterator = this.#iterator;
      this.#iterator = undefined;
      try {
        const closing = iterator?.return?.();
        if (closing) {
          void Promise.resolve(closing).catch((cause) => {
            this.#error = cause;
            this.host.requestUpdate();
          });
        }
      } catch (cause) {
        this.#error = cause;
        this.host.requestUpdate();
      }
    }
  }

  return new StreamController();
}
