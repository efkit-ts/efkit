import { Context } from "effect";
import { prepareSpan } from "./prepare-span.js";
import type { Effect } from "effect";

export function prepareTrace<P = never>(
  name: string,
  provide: (context: Context.Context<never>) => Context.Context<P>,
): <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  services?: Context.Context<never>,
) => Effect.Effect<A, E, Exclude<R, P>> {
  return prepareSpan<Context.Context<P>, P>(
    name,
    provide,
    <R>(inherited: Context.Context<R>, provided: Context.Context<P>) => {
      let result = inherited;
      for (const [key, service] of provided.mapUnsafe) {
        result = Context.addUnsafe(result, key, service);
      }
      // Enumerating erased keys above installs all of P without flattening inherited services.
      return result as Context.Context<R | P>;
    },
  );
}
