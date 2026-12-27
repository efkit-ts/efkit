import type { Context } from "effect";
import { defineProperty, environmentOf } from "@efkit/ui-platform-lit/controllers";

/** A property decorator that resolves an Effect service from the page environment. */
export function useService<I, S>(token: Context.Key<I, S>) {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      return () => {
        const source = host as unknown as {
          resolve?: (token: Context.Key<I, S>) => S | undefined;
        };
        return typeof source.resolve === "function"
          ? source.resolve(token)
          : environmentOf(host)?.resolve(token);
      };
    });
  };
}
