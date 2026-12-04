import type { ModuleClass, ModuleConfiguration } from "@efkit/core/contracts";
import type { ApplicationHost, ApplicationOptions } from "../types/application.js";
import { createApplicationHost } from "./create-application-host.js";

export async function bootstrap<M extends ModuleClass>(
  root: M,
  options?: ApplicationOptions<ModuleConfiguration<M>>,
): Promise<ApplicationHost> {
  const app = createApplicationHost(root, options);
  await app.start();
  return app;
}
