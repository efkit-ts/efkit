import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { observesEmptyStages } from "../runtime/observes-empty-stages.js";
import { prepareSpan } from "./prepare-span.js";

export function prepareTrace<P = never>(
  name: string,
  provide: (context: Context.Context<never>) => Context.Context<P>,
): <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  services?: Context.Context<never>,
) => Effect.Effect<A, E, Exclude<R, P>> {
  const traced = prepareSpan<Context.Context<P>, P>(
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
  return <A, E, R>(effect: Effect.Effect<A, E, R>, services?: Context.Context<never>) =>
    Effect.withFiber((fiber) => {
      if (!observesEmptyStages(fiber.cache)) {
        const provided = provide(fiber.context);
        if (provided.mapUnsafe.size === 0 && services === undefined) {
          return effect as Effect.Effect<A, E, Exclude<R, P>>;
        }
        return Effect.updateContext(effect, ((inherited: Context.Context<Exclude<R, P>>) => {
          let result = inherited as Context.Context<never>;
          for (const [key, service] of provided.mapUnsafe) {
            result = Context.addUnsafe(result, key, service);
          }
          if (services !== undefined) {
            for (const [key, service] of services.mapUnsafe) {
              result = Context.addUnsafe(result, key, service);
            }
          }
          return result as Context.Context<R>;
        }) as (context: Context.Context<Exclude<R, P>>) => Context.Context<R>) as Effect.Effect<
          A,
          E,
          Exclude<R, P>
        >;
      }
      return traced(effect, services);
    });
}
