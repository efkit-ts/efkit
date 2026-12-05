import type { Scope } from "effect";
import { SettingsService, CurrentLifecycle, runLifecycle } from "@efkit/core";
import { Cause, Context, Effect, Layer } from "effect";
import { ApplicationConfig } from "../services/application-config.js";

export function createProgram<A, E, R>(
  program: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, Exclude<R, Scope.Scope | CurrentLifecycle | SettingsService>>;
export function createProgram<A, E, R, O, EL, RL>(
  program: Effect.Effect<A, E, R>,
  services: Layer.Layer<O, EL, RL>,
): Effect.Effect<
  A,
  E | EL,
  | Exclude<R, O | Scope.Scope | CurrentLifecycle | SettingsService>
  | Exclude<RL, Scope.Scope | CurrentLifecycle | SettingsService>
>;
export function createProgram(
  program: Effect.Effect<unknown, unknown, unknown>,
  services?: Layer.Layer<unknown, unknown, unknown>,
): Effect.Effect<unknown, unknown, unknown> {
  if (services !== undefined && !Layer.isLayer(services)) {
    throw new TypeError("Native applications require an Effect program and a Layer");
  }
  return Effect.scoped(
    Effect.gen(function* () {
      const environment = yield* Effect.context<never>();
      const existing = Context.getOrUndefined(environment, SettingsService.key);
      const root = existing ?? (yield* SettingsService.make(yield* ApplicationConfig));
      const application = Effect.gen(function* () {
        const config = yield* SettingsService.key;
        const settings = config.snapshot;
        const run = runLifecycle(
          settings.app?.name ?? "application",
          "run",
          Effect.scoped(program),
        );
        return yield* run.pipe(Effect.provideContext(config.context()));
      });
      return yield* (services ? Effect.provide(application, services) : application).pipe(
        Effect.onError((cause) => {
          if (Cause.hasInterruptsOnly(cause)) {
            return Effect.void;
          }
          const info = Context.getOrUndefined(Cause.annotations(cause), CurrentLifecycle);
          return Effect.logError("Application failed").pipe(
            Effect.provideContext(root.context()),
            Effect.annotateLogs({
              lifecycle: info?.name ?? root.snapshot.app?.name ?? "application",
              stage: info?.stage ?? "run",
            }),
          );
        }),
        Effect.provideContext(root.context()),
      );
    }),
  );
}
