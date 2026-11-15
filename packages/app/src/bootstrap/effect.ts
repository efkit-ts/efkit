import { Effect, Scope } from "effect";
import { createApplication } from "./create-application.js";
import type { ModuleClass, ModuleConfiguration } from "@effex/core/contracts";
import type { Application, ApplicationOptions } from "../types/application.js";

export function application<M extends ModuleClass>(
  root: M,
  options?: ApplicationOptions<ModuleConfiguration<M>>,
): Effect.Effect<Application, unknown, Scope.Scope> {
  return Effect.acquireRelease(
    Effect.tryPromise({
      try: async () => {
        const app = createApplication(root, options);
        await app.start();
        return app;
      },
      catch: (error) => error,
    }),
    (app) =>
      Effect.orDie(
        Effect.tryPromise({
          try: () => app.shutdown(),
          catch: (error) => error,
        }),
      ),
  );
}
