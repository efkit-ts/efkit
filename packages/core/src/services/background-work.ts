import { Context } from "effect";
import type { Effect, Scope } from "effect";

export class BackgroundWork extends Context.Service<
  BackgroundWork,
  {
    readonly start: <E, R>(
      acquire: Effect.Effect<Effect.Effect<void, E, R>, E, R | Scope.Scope>,
    ) => Effect.Effect<void, E, R>;
  }
>()("effex/BackgroundWork") {}
