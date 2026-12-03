import type { InjectionToken } from "@effex/core";
import { methodDependency } from "@effex/core/extension";
import { Effect, Predicate } from "effect";
import type { PolicyHandle } from "../runtime/policy-handle.js";
import type { CacheKind, CachePolicy } from "../types/cache.js";
import type { CacheableConstraint } from "../types/cacheable.js";

type RuntimePolicy<Args extends readonly unknown[], A, Kind extends CacheKind, E, R> = PolicyHandle<
  Args,
  A,
  Kind,
  E,
  R
> & {
  readonly runPromise?: (args: Args, load: () => Promise<A>) => Promise<A>;
};

function isPolicyHandle<Args extends readonly unknown[], A, Kind extends CacheKind, E, R>(
  value: unknown,
): value is RuntimePolicy<Args, A, Kind, E, R> {
  return (
    Predicate.isObject(value) &&
    (value.kind === "promise" || value.kind === "effect") &&
    typeof value.getEffect === "function" &&
    typeof value.getPromise === "function" &&
    typeof value.invalidate === "function"
  );
}

export function Cacheable<
  Args extends readonly unknown[],
  A,
  Kind extends CacheKind,
  E = never,
  R = never,
>(token: InjectionToken<CachePolicy<Args, A, Kind, E, R>>) {
  return <This extends object, Method extends (this: This, ...args: Args) => unknown>(
    method: Method & CacheableConstraint<Method, Args, A, Kind, E, R>,
    context: ClassMethodDecoratorContext<This, Method>,
  ) => {
    if (context.kind !== "method" || context.private || context.static) {
      throw new TypeError("@Cacheable requires a public instance method");
    }
    function wrapped(this: This, ...args: Parameters<Method>): ReturnType<Method> {
      const value: unknown = resolve(this);
      if (!isPolicyHandle<Parameters<Method>, A, Kind, E, R>(value)) {
        throw new TypeError("Invalid cache policy handle");
      }
      const policy = value;
      if (policy.kind === "promise") {
        if (typeof policy.runPromise !== "function") {
          throw new TypeError("Invalid cache policy handle");
        }
        const output: unknown = policy.runPromise(args, () => {
          const value: unknown = Reflect.apply(method, this, args);
          return value as Promise<A>;
        });
        return output as ReturnType<Method>;
      }
      if (policy.kind === "effect" && typeof policy.getEffect === "function") {
        const output: unknown = policy.getEffect(args, () => {
          const value: unknown = Reflect.apply(method, this, args);
          return value as Effect.Effect<A, E, R>;
        });
        return output as ReturnType<Method>;
      }
      throw new TypeError("Invalid cache policy handle");
    }
    const resolve = methodDependency(wrapped, token, undefined, method);
    return wrapped;
  };
}
