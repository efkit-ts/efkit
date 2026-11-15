import { createApplication } from "./create-application.js";
import type { ModuleClass, ModuleConfiguration } from "@effex/core/contracts";
import type { Application, ApplicationOptions } from "../types/application.js";

export async function bootstrap<M extends ModuleClass>(
  root: M,
  options?: ApplicationOptions<ModuleConfiguration<M>>,
): Promise<Application> {
  const app = createApplication(root, options);
  await app.start();
  return app;
}
