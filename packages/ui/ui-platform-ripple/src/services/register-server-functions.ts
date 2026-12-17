import type { RippleServerFunctions } from "./ripple-actions.js";
import { serverFunctionRegistry } from "./server-function-registry.js";

/**
 * Registers server functions for every `RippleUiPlatform` the application builds. `@efkit/vite`
 * calls it from the server entry with the action modules it finds; an application that builds
 * its own pipeline calls it before providing the platform.
 */
export function registerServerFunctions(functions: RippleServerFunctions): void {
  serverFunctionRegistry.register(functions);
}
