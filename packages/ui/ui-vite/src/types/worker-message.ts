import type { HotPayload } from "vite";

/**
 * What the dev worker and its parent send each other over the IPC channel: the worker's module
 * runner fetches through the parent's SSR environment, which sends it that environment's hot updates.
 */
export type WorkerMessage =
  /** From the worker: its runner is ready for the environment's hot updates. */
  | { readonly connect: true }
  /** From the worker: a call to the environment, such as `fetchModule`. */
  | { readonly invoke: number; readonly payload: HotPayload }
  /** From the parent: the environment's answer to the worker's call of the same number. */
  | { readonly invoke: number; readonly reply: { result: unknown } | { error: unknown } }
  /** From the worker: `main` failed, such as a module that did not transform, before the worker exits. */
  | { readonly failed: string }
  /** Either way: a hot update, or a custom event such as `vite:invalidate`. */
  | { readonly hot: HotPayload };
