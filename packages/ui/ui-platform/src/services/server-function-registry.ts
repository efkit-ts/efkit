import type { ServerFunctions } from "../types/ui.js";

const registered: ServerFunctions = {};

/** The server functions the application's build handed over, which the platform serves. */
export const serverFunctionRegistry = {
  register(functions: ServerFunctions): void {
    Object.assign(registered, functions);
  },
  all(): ServerFunctions {
    return registered;
  },
};
