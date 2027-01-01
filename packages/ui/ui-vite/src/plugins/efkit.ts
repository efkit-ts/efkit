import type { PluginOption } from "vite";
import { efkitCompiler } from "@efkit/compiler";
import type { EfkitOptions } from "../types/efkit-options.js";
import { resolveOptions } from "../lib/resolve-options.js";
import { efkitActions } from "./efkit-actions.js";
import { efkitBrowser } from "./efkit-browser.js";
import { efkitBuild } from "./efkit-build.js";
import { efkitDev } from "./efkit-dev.js";
import { efkitModules } from "./efkit-modules.js";
import { efkitRouteTypes } from "./efkit-route-types.js";
import { efkitRoutes } from "./efkit-routes.js";
import { efkitServerHot } from "./efkit-server-hot.js";

/**
 * The compiler's service-key analysis wires the server's DI, which the browser never plans, and
 * reads the files as they are on disk, not as `efkitBrowser` leaves them: it runs for the server only.
 */
const serverOnlyInjection = (plugin: ReturnType<typeof efkitCompiler>[number]) =>
  plugin.name === "efkit:injection"
    ? {
        ...plugin,
        applyToEnvironment: (environment: { config: { consumer: string } }) =>
          environment.config.consumer !== "client",
      }
    : plugin;

/**
 * The Vite plugins of an Efkit UI application: the renderer's compiler for its components, Efkit's
 * compiler for the decorators, the browser entry and assets, the dev server that runs `main` and
 * replaces its components in place, and the build.
 */
export function efkit(options: EfkitOptions): PluginOption[] {
  const resolved = resolveOptions(options);
  return [
    efkitBuild(resolved),
    efkitRoutes(resolved),
    efkitRouteTypes(resolved),
    efkitBrowser(resolved),
    efkitModules(resolved),
    efkitActions(resolved),
    efkitDev(resolved),
    efkitServerHot(resolved),
    ...options.renderer.plugins,
    ...efkitCompiler().map(serverOnlyInjection),
  ] as PluginOption[];
}
