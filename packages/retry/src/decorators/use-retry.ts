import { UseLayer } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";
import type { RetryOptions, UseRetryOptions } from "../types/retry.js";
import { validateOptions } from "../lib/validate-options.js";
import { policyToken } from "../policies/token.js";

/** Registers the named retry policy: `UseRetry({ name }, options)`. */
export const UseRetry = createDecorator<RetryOptions, UseRetryOptions>({
  name: "UseRetry",
  input: "statics-first",
  check: validateOptions,
  decorate: (options, { name }) => [
    UseLayer({
      token: policyToken(name),
      *use() {
        return yield* options;
      },
    }),
  ],
});
