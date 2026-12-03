import type { Effect } from "effect";
import { methodDependency } from "@effex/core/extension";
import type { RetryOptions } from "../types/retry.js";
import { policyToken } from "../policies/token.js";
import { retry } from "../runtime/retry.js";

type Retryable = Promise<unknown> | Effect.Effect<unknown, unknown, unknown>;

export function Retry(name: string | symbol, overrides?: Partial<RetryOptions>) {
  const token = policyToken(name);
  const local = { ...overrides };
  return <This extends object, Args extends unknown[], Result extends Retryable>(
    method: (this: This, ...args: Args) => Result,
    context: ClassMethodDecoratorContext<This, (this: This, ...args: Args) => Result>,
  ) => {
    if (context.kind !== "method" || context.static || context.private) {
      throw new TypeError("@Retry requires a non-private instance method");
    }
    function wrapped(this: This, ...args: Args): Result {
      // retry returns the same kind (Promise or Effect) as the decorated method.
      return retry({ ...resolve(this), ...local }, () => method.apply(this, args)) as Result;
    }
    const resolve = methodDependency(wrapped, token, undefined, method);
    return wrapped;
  };
}
