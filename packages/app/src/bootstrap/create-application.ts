import { Effect } from "effect";
import { prepareApplication } from "./prepare-application.js";
import type { ModuleClass, ModuleConfiguration } from "@effex/core/contracts";
import type { ApplicationOptions } from "../types/application.js";

export function createApplication<M extends ModuleClass, R = never>(
  root: M,
  configuration:
    | ApplicationOptions<ModuleConfiguration<M>>
    | Effect.Effect<ApplicationOptions<ModuleConfiguration<M>>, unknown, R> = {},
): Effect.Effect<void, unknown, R> {
  const acquire = Effect.isEffect(configuration)
    ? Effect.flatMap(configuration, (options) => Effect.sync(prepareApplication(root, options)))
    : Effect.sync(prepareApplication(root, configuration));
  return Effect.scoped(
    Effect.gen(function* () {
      const app = yield* Effect.acquireRelease(acquire, (app) =>
        Effect.orDie(app.shutdownEffect()),
      );
      yield* app.startEffect();
      yield* app.executeEffect();
    }),
  );
}
