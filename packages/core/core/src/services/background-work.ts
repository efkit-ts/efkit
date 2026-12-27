import type * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";
import * as Context from "effect/Context";

export class BackgroundWork extends Context.Service<
  BackgroundWork,
  {
    readonly start: <E, R>(
      acquire: Effect.Effect<Effect.Effect<void, E, R>, E, R | Scope.Scope>,
    ) => Effect.Effect<void, E, R>;
  }
>()("efkit/BackgroundWork") {}
