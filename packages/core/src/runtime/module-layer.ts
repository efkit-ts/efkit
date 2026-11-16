import { Cause, Context, Effect, Exit, Layer, Scope } from "effect";
import { runLifecycle } from "./run-lifecycle.js";
import type { EffectLifecycle } from "../types/effect-lifecycle.js";
import { ConfigService } from "../services/config-service.js";
import { ApplicationConfig } from "../services/application-config.js";
import { snapshotConfig } from "../configuration/snapshot-config.js";

function shutdown<R, O>(
  lifecycle: Pick<EffectLifecycle<unknown, R>, "name" | "stop" | "drain">,
  context: () => Context.Context<O>,
) {
  return Effect.gen(function* () {
    let failure = Cause.empty;
    for (const [stage, effect] of [
      ["stop", lifecycle.stop],
      ["drain", lifecycle.drain],
    ] as const) {
      if (!effect) continue;
      const exit = yield* Effect.exit(
        runLifecycle(lifecycle.name, stage, effect).pipe(Effect.provideContext(context())),
      );
      if (Exit.isFailure(exit)) failure = Cause.combine(failure, exit.cause);
    }
    if (failure.reasons.length === 0) return;
    return yield* Effect.failCause(failure);
  });
}

export function moduleLayer<O, E, R, EL = never, RL = never, EC = never, RC = never>(
  layer: Layer.Layer<O, E, R>,
  lifecycle: EffectLifecycle<EL, RL, EC, RC>,
) {
  const definition = Object.freeze({ ...lifecycle });
  if ("applicationConfig" in definition)
    throw new TypeError("Modules cannot change application settings");
  for (const stage of ["init", "start", "ready", "stop", "drain"] as const) {
    const effect = definition[stage];
    if (effect !== undefined && !Effect.isEffect(effect))
      throw new TypeError(`${definition.name}.${stage} must be an Effect`);
  }
  return Layer.fromBuildMemo((memo, scope) =>
    Effect.gen(function* () {
      const environment = yield* Effect.context<never>();
      let root = Context.getOrUndefined(environment, ConfigService.key);
      if (!root) {
        root = yield* ConfigService.make(yield* ApplicationConfig);
      }
      const config =
        definition.config === undefined
          ? undefined
          : Effect.isEffect(definition.config)
            ? yield* Effect.scoped(
                runLifecycle(definition.name, "configure", definition.config).pipe(
                  Effect.provideContext(root.context()),
                ),
              )
            : definition.config;
      const scoped = root.forModule(config ? [snapshotConfig(config)] : []);
      const context = yield* runLifecycle(
        definition.name,
        "acquire",
        Layer.buildWithMemoMap(layer, memo, scope),
      ).pipe(Effect.provideContext(scoped.context()));
      const environmentForStage = () => Context.merge(context, scoped.context());
      let initialized = false;
      yield* Effect.addFinalizer(() =>
        initialized ? Effect.scoped(shutdown(definition, environmentForStage)) : Effect.void,
      ).pipe(Scope.provide(scope));
      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* runLifecycle(definition.name, "init", definition.init ?? Effect.void).pipe(
            Effect.provideContext(environmentForStage()),
            Effect.onExit((exit) =>
              Effect.sync(() => {
                if (Exit.isSuccess(exit)) initialized = true;
              }),
            ),
          );
          if (definition.start)
            yield* runLifecycle(definition.name, "start", definition.start).pipe(
              Effect.provideContext(environmentForStage()),
            );
          if (definition.ready)
            yield* runLifecycle(definition.name, "ready", definition.ready).pipe(
              Effect.provideContext(environmentForStage()),
            );
        }),
      );
      return Context.merge(context, root.context());
    }),
  );
}
