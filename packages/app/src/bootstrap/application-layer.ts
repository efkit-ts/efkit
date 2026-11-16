import { Layer } from "effect";
import { createModuleApplication } from "./create-module-application.js";
import { Application } from "../services/application.js";
import type { ModuleClass, ModuleConfiguration } from "@effex/core/contracts";
import type { ApplicationOptions } from "../types/application.js";

export function applicationLayer<M extends ModuleClass, R = never>(
  root: M,
  options?: ApplicationOptions<ModuleConfiguration<M>>,
): Layer.Layer<Application, unknown, R> {
  return Layer.effect(Application, createModuleApplication<M, R>(root, options));
}
