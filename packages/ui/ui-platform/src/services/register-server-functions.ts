import type { ServerFunctions } from "../types/ui.js";
import { serverFunctionRegistry } from "./server-function-registry.js";

/**
 * Registers server functions for every UI platform the application builds. `@efkit/vite`
 * calls it from the server entry with the action modules it finds; an application that builds
 * its own pipeline calls it before providing the platform.
 */
export function registerServerFunctions(functions: ServerFunctions): void {
  serverFunctionRegistry.register(functions);
}
