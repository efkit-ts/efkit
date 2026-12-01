import type { ModuleRegistration, Provider } from "./core.js";

export type Declaration =
  | { readonly kind: "import"; readonly registration: ModuleRegistration }
  | { readonly kind: "provider"; readonly provider: Provider };
