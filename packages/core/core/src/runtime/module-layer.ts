import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import type { EffectLifecycle } from "../types/effect-lifecycle.js";
import { snapshotConfig } from "../configuration/snapshot-config.js";
import { ApplicationConfig } from "../services/application-config.js";
import { ConfigService } from "../services/config-service.js";
import { runLifecycle } from "./run-lifecycle.js";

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
      if (!effect) {
        continue;
      }
      const exit = yield* Effect.exit(
        runLifecycle(lifecycle.name, stage, effect).pipe(Effect.provideContext(context())),
      );
      if (Exit.isFailure(exit)) {
        failure = Cause.combine(failure, exit.cause);
      }
    }
    if (failure.reasons.length === 0) {
      return;
    }
    return yield* Effect.failCause(failure);
  });
}

function startup<E, R, O>(
  lifecycle: Pick<EffectLifecycle<E, R>, "name" | "init" | "start" | "ready">,
  context: () => Context.Context<O>,
  markInitialized: () => void,
) {
  return Effect.scoped(
    Effect.gen(function* () {
      yield* runLifecycle(lifecycle.name, "init", lifecycle.init ?? Effect.void).pipe(
        Effect.provideContext(context()),
        Effect.onExit((exit) =>
          Effect.sync(() => {
            if (Exit.isSuccess(exit)) {
              markInitialized();
            }
          }),
        ),
      );
      if (lifecycle.start) {
        yield* runLifecycle(lifecycle.name, "start", lifecycle.start).pipe(
          Effect.provideContext(context()),
        );
      }
      if (lifecycle.ready) {
        yield* runLifecycle(lifecycle.name, "ready", lifecycle.ready).pipe(
          Effect.provideContext(context()),
        );
      }
    }),
  );
}

export function moduleLayer<O, E, R, EL = never, RL = never, EC = never, RC = never>(
  layer: Layer.Layer<O, E, R>,
  lifecycle: EffectLifecycle<EL, RL, EC, RC>,
) {
  const definition = Object.freeze({ ...lifecycle });
  if ("applicationConfig" in definition) {
    throw new TypeError("Modules cannot change application settings");
  }
  for (const stage of ["init", "start", "ready", "stop", "drain"] as const) {
    const effect = definition[stage];
    if (effect !== undefined && !Effect.isEffect(effect)) {
      throw new TypeError(`${definition.name}.${stage} must be an Effect`);
    }
  }
  return Layer.fromBuildMemo((memo, scope) =>
    Effect.gen(function* () {
      const environment = yield* Effect.context<never>();
      let root = Context.getOrUndefined(environment, ConfigService.key);
      root ??= yield* ConfigService.make(yield* ApplicationConfig);
      let config = definition.config;
      if (Effect.isEffect(config)) {
        config = yield* Effect.scoped(
          runLifecycle(definition.name, "configure", config).pipe(
            Effect.provideContext(root.context()),
          ),
        );
      }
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
      yield* startup(definition, environmentForStage, () => {
        initialized = true;
      });
      return Context.merge(context, root.context());
    }),
  );
}
