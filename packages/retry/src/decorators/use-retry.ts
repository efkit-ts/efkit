import type { ModuleClass } from "@efkit/core/contracts";
import { serviceKey, UseLayer } from "@efkit/core";
import type { RetryOptions, UseRetryOptions } from "../types/retry.js";
import { validateOptions } from "../lib/validate-options.js";
import { policyToken } from "../policies/token.js";

export function UseRetry({
  name,
  inject,
  useFactory,
}: UseRetryOptions): (target: ModuleClass) => void {
  return UseLayer<RetryOptions>({
    token: policyToken(name),
    async *use() {
      const dependencies: unknown[] = [];
      for (const token of inject ?? []) {
        dependencies.push(yield* serviceKey(token));
      }
      return validateOptions(await useFactory(...(dependencies as never[])));
    },
  });
}
