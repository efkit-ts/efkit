import type { ModuleClass } from "@efkit/core/contracts";
import { Layer } from "effect";
import type { ApplicationOptions } from "../types/application.js";
import { Application } from "../services/application.js";
import { createModuleApplication } from "./create-module-application.js";

export function applicationLayer<M extends ModuleClass, R = never>(
  root: M,
  options?: ApplicationOptions,
): Layer.Layer<Application, unknown, R> {
  return Layer.effect(Application, createModuleApplication<M, R>(root, options));
}
