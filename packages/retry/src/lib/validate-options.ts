import type { RetryOptions } from "../types/retry.js";

export function validateOptions(options: RetryOptions): RetryOptions {
  if (!options || !Number.isSafeInteger(options.attempts) || options.attempts < 1) {
    throw new RangeError(
      "Retry attempts must be a positive safe integer (including the first call)",
    );
  }
  if (options.backoff !== undefined && typeof options.backoff !== "function") {
    throw new TypeError("Retry backoff must be a function");
  }
  if (options.failPolicy !== undefined && typeof options.failPolicy !== "function") {
    throw new TypeError("Retry failPolicy must be a function");
  }
  return Object.freeze({ ...options });
}
