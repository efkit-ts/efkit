import { injectionPlugin } from "./injection-plugin.js";
import { tsrsTransform } from "./tsrs-transform.js";
import type { Plugin } from "rolldown";
import type { CompilerOptions } from "../types/compiler.js";

export function effexCompiler(options: CompilerOptions = {}): Plugin[] {
  return [injectionPlugin(options), tsrsTransform()];
}
