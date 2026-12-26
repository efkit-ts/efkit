import type { ModuleClass } from "@efkit/core/contracts";
import * as Effect from "effect/Effect";
import type { ApplicationOptions } from "../types/application.js";
import { prepareApplication } from "./prepare-application.js";

/** Omitted settings inherit the ambient `ApplicationConfig`; a supplied object, even `{}`, replaces it. */
export function createApplication<M extends ModuleClass, R = never>(
  root: M,
  options?: ApplicationOptions | Effect.Effect<ApplicationOptions, unknown, R>,
): Effect.Effect<void, unknown, R> {
  const acquire = Effect.isEffect(options)
    ? Effect.flatMap(options, (resolved) => Effect.sync(prepareApplication(root, resolved)))
    : Effect.sync(prepareApplication(root, options));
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
