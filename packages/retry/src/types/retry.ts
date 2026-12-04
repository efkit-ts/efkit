import type { Awaitable, Token } from "@efkit/core/contracts";
import type { RetryPolicy } from "../policies/decision.js";

export interface RetryOptions {
  /** Total calls, including the first one. */
  readonly attempts: number;
  /** Milliseconds to wait after the numbered failed attempt (starting at 1). */
  readonly backoff?: (attempt: number) => number;
  readonly failPolicy?: (error: unknown) => RetryPolicy;
}

export interface UseRetryOptions {
  readonly name: string | symbol;
  readonly inject?: readonly Token[];
  readonly useFactory: (...dependencies: never[]) => Awaitable<RetryOptions>;
}
