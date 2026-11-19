import { UseLayer } from "@effex/core";
import { policyToken } from "../policies/token.js";
import { validateOptions } from "../lib/validate-options.js";
import type { ModuleClass } from "@effex/core/contracts";
import type { RetryOptions, UseRetryOptions } from "../types/retry.js";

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
