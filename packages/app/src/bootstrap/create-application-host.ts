import type { ModuleClass, ModuleConfiguration } from "@effex/core/contracts";
import type { ApplicationHost, ApplicationOptions } from "../types/application.js";
import { PromiseApplicationHost } from "../services/application-host.js";
import { prepareApplication } from "./prepare-application.js";

export function createApplicationHost<M extends ModuleClass>(
  root: M,
  options?: ApplicationOptions<ModuleConfiguration<M>>,
): ApplicationHost {
  return new PromiseApplicationHost(prepareApplication(root, options)());
}
