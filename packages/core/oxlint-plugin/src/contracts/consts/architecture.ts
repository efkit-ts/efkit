import type { Layer } from "../../types/architecture.js";

export const architecture = {
  domain: ["domain", "interface", "lib"],
  application: ["domain", "application", "interface", "lib"],
  infrastructure: ["domain", "application", "infrastructure", "interface", "lib"],
  interface: ["interface", "lib"],
  lib: ["lib"],
} satisfies Record<Layer, readonly Layer[]>;
