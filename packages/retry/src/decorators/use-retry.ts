import type { ModuleClass } from "@efkit/core/contracts";
import { UseLayer } from "@efkit/core";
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
    ...(inject ? { inject } : {}),
    useFactory: async (...deps) => validateOptions(await useFactory(...deps)),
  });
}
