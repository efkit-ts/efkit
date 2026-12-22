import type { WsRetryContext } from "../types/ws.js";

const RETRYABLE_CODES: ReadonlySet<number> = new Set([1000, 1001, 1006, 1011, 1012, 1013, 1014]);

/** The retryable close-code policy and exponential backoff with jitter. */
export const wsRetry = {
  isRetryableCode(code: number | undefined): boolean {
    return code === undefined || RETRYABLE_CODES.has(code);
  },
  shouldRetry(
    close: WsRetryContext,
    options: {
      readonly reconnect: boolean;
      readonly retryOnClose?: ((close: WsRetryContext) => boolean) | undefined;
    },
  ): boolean {
    if (!options.reconnect) {
      return false;
    }
    if (options.retryOnClose !== undefined) {
      return options.retryOnClose(close);
    }
    return wsRetry.isRetryableCode(close.code);
  },
  delay(attempt: number, base: number, max: number): number {
    if (base <= 0) {
      return 0;
    }
    const exponential = Math.min(max, base * 2 ** Math.max(0, attempt - 1));
    const jittered = exponential * (0.8 + Math.random() * 0.4);
    return Math.min(max, Math.round(jittered));
  },
};
