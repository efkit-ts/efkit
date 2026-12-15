import type { PluginOption } from "vite";
import { efkitCompiler } from "@efkit/compiler";
import { ripple } from "@ripple-ts/vite-plugin";
import type { EfkitOptions } from "../types/efkit-options.js";
import { resolveOptions } from "../lib/resolve-options.js";
import { efkitActions } from "./efkit-actions.js";
import { efkitBuild } from "./efkit-build.js";
import { efkitDev } from "./efkit-dev.js";
import { efkitModules } from "./efkit-modules.js";

/**
 * The Vite plugins of an Efkit UI application: Ripple's compiler for `.tsrx`, Efkit's compiler for
 * the decorators, the browser entry and assets, the dev server that runs `main`, and the build.
 */
export function efkit(options: EfkitOptions = {}): PluginOption[] {
  const resolved = resolveOptions(options);
  return [
    efkitBuild(resolved),
    efkitModules(resolved),
    efkitActions(resolved),
    efkitDev(resolved),
    ...ripple({ excludeRippleExternalModules: true }),
    ...efkitCompiler(),
  ] as PluginOption[];
}
