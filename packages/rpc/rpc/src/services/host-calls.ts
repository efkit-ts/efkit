import type { Context } from "effect";
import { Effect } from "effect";

/**
 * Runs calls that arrive from a host callback (an HTTP request, a socket message), outside the
 * lifecycle fiber, and aborts the ones still running when the adapter closes.
 */
export class HostCalls {
  readonly #active = new Set<AbortController>();

  constructor(private readonly environment: Context.Context<never>) {}

  /** Runs `work` with the adapter's context. `signal` is the host's own abort, such as a closed request. */
  run<A, E>(work: Effect.Effect<A, E>, signal?: AbortSignal): Promise<A> {
    const controller = new AbortController();
    this.#active.add(controller);
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) {
      abort();
    }
    return Effect.runPromise(work.pipe(Effect.provideContext(this.environment)), {
      signal: controller.signal,
    }).finally(() => {
      this.#active.delete(controller);
      signal?.removeEventListener("abort", abort);
    });
  }

  abortAll = () =>
    Effect.sync(() => {
      for (const controller of this.#active) {
        controller.abort();
      }
    });
}
