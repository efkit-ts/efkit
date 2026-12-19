import type { ServerFunctions, UiAssets } from "../types/ui.js";
import { uiAssets } from "../lib/ui-assets.js";
import { serverFunctionRegistry } from "./server-function-registry.js";

/**
 * Registers what the application's build handed over for every UI platform the application
 * builds. `@efkit/vite` calls it from the server entry with the server functions it compiled and
 * the browser's scripts and stylesheets, which the head of every document then carries; an
 * application that builds its own pipeline calls it before providing the platform.
 */
export function registerServerFunctions(functions: ServerFunctions, assets?: UiAssets): void {
  serverFunctionRegistry.register(functions);
  if (assets) {
    uiAssets.set(assets);
  }
}
