import type { ModuleClass, ModuleConfiguration } from "@effex/core/contracts";
import type { Scope } from "effect";
import { Effect } from "effect";
import type { Application, ApplicationOptions } from "../types/application.js";
import { prepareApplication } from "./prepare-application.js";

export function createModuleApplication<M extends ModuleClass, R = never>(
  root: M,
  options: ApplicationOptions<ModuleConfiguration<M>> = {},
): Effect.Effect<Application, unknown, Scope.Scope | R> {
  const prepare = prepareApplication(root, options);
  return Effect.gen(function* () {
    const app = yield* Effect.acquireRelease(Effect.sync(prepare), (app) =>
      Effect.orDie(app.shutdownEffect()),
    );
    yield* app.startEffect();
    return app;
  });
}
