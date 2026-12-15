import type { RippleServerFunctions } from "./ripple-actions.js";

const registered: RippleServerFunctions = {};

/** The server functions the application's build handed over, which the platform serves. */
export const serverFunctionRegistry = {
  register(functions: RippleServerFunctions): void {
    Object.assign(registered, functions);
  },
  all(): RippleServerFunctions {
    return registered;
  },
};
