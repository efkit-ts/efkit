import type { Plugin, ResolvedConfig } from "vite";
import { join, relative, sep } from "node:path";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { actionExports } from "../lib/action-exports.js";
import { virtualIds } from "../lib/virtual-ids.js";

const registration = (options: ResolvedEfkitOptions) =>
  [
    `import { registerServerFunctions as __efkitRegister } from "${options.renderer.runtime}";`,
    `import { serverFunctions as __efkitServerFunctions } from "${virtualIds.actions}";`,
    `__efkitRegister(__efkitServerFunctions);`,
    "",
  ].join("\n");

const actionsModule = (
  options: ResolvedEfkitOptions,
) => `const actions = import.meta.glob("/src/**/*.{action,actions}.{ts,js,mts,mjs}", { eager: true });
const components = import.meta.glob("/src/**/*.${options.renderer.extension}", { eager: true });
const declared = ${options.renderer.componentFunctions};
export const serverFunctions = {
  ...actions,
  ...Object.fromEntries(
    Object.entries(components)
      .map(([path, module]) => [path, declared(module)])
      .filter(([, functions]) => Object.keys(functions).length > 0),
  ),
};`;

const actionFile = /\.actions?\.[cm]?[jt]s$/;

/**
 * Server actions: a module that starts with `"use server"` is the server's own, and the browser is
 * given a call to each export in its place, so what the file imports never leaves the server.
 * `virtual:efkit/actions` gathers every action module, and the server functions every component declares, and the server entry registers them with the runtime.
 */
export function efkitActions(options: ResolvedEfkitOptions): Plugin {
  let config: ResolvedConfig;
  return {
    name: "efkit:actions",
    configResolved(resolved) {
      config = resolved;
    },
    resolveId(id) {
      return id === virtualIds.actions ? id : undefined;
    },
    load(id) {
      return id === virtualIds.actions ? actionsModule(options) : undefined;
    },
    transform: {
      filter: { id: { include: /\.[cm]?[jt]sx?$/, exclude: [/node_modules/, /\.d\.[cm]?ts$/] } },
      handler(code, id) {
        if (
          this.environment.config.consumer !== "client" &&
          id === join(config.root, options.main)
        ) {
          return { code: registration(options) + code, map: { mappings: "" } };
        }
        if (!code.includes("use server")) {
          return null;
        }
        const exports = actionExports(this.parse(code) as never);
        if (!exports.serverFile) {
          return null;
        }
        if (!actionFile.test(id)) {
          this.error(
            `${id} starts with "use server" and must be named *.action.ts or *.actions.ts`,
          );
        }
        if (exports.unsupported.length > 0) {
          this.error(
            `${id}: a "use server" module exports named functions only (${exports.unsupported.join(", ")})`,
          );
        }
        if (this.environment.config.consumer !== "client") {
          return null;
        }
        const path = `/${relative(config.root, id).split(sep).join("/")}`;
        return { code: options.renderer.stubs(path, exports.names), map: null };
      },
    },
  };
}
