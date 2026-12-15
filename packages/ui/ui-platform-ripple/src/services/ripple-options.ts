import type { RippleServerFunctions } from "./ripple-actions.js";

/** What `RipplePlatform.configure` takes. */
export interface RippleRendererOptions {
  /** The `_$_server_$_` export of each `.tsrx` module with `module server`, by root-relative path. */
  readonly serverFunctions?: RippleServerFunctions;
}
