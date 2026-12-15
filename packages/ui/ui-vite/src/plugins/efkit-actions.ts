import type { Plugin, ResolvedConfig } from "vite";
import { join, relative, sep } from "node:path";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { actionExports } from "../lib/action-exports.js";
import { actionStubs } from "../lib/action-stubs.js";
import { virtualIds } from "../lib/virtual-ids.js";

const registration = [
  `import { registerServerFunctions as __efkitRegister } from "@efkit/ui-platform-ripple";`,
  `import { serverFunctions as __efkitServerFunctions } from "${virtualIds.actions}";`,
  `__efkitRegister(__efkitServerFunctions);`,
  "",
].join("\n");

const actionsModule = `const actions = import.meta.glob("/src/**/*.{action,actions}.{ts,js,mts,mjs}", { eager: true });
const components = import.meta.glob("/src/**/*.tsrx", { eager: true });
export const serverFunctions = {
  ...actions,
  ...Object.fromEntries(
    Object.entries(components)
      .filter(([, module]) => module._$_server_$_)
      .map(([path, module]) => [path, module._$_server_$_]),
  ),
};`;

const actionFile = /\.actions?\.[cm]?[jt]s$/;

/**
 * Server actions: a module that starts with `"use server"` is the server's own, and the browser is
 * given a call to each export in its place, so what the file imports never leaves the server.
 * `virtual:efkit/actions` gathers every action module, and the `module server` functions of every
 * component, and the server entry registers them with the runtime.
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
      return id === virtualIds.actions ? actionsModule : undefined;
    },
    transform: {
      filter: { id: { include: /\.[cm]?[jt]sx?$/, exclude: [/node_modules/, /\.d\.[cm]?ts$/] } },
      handler(code, id) {
        if (
          this.environment.config.consumer !== "client" &&
          id === join(config.root, options.main)
        ) {
          return { code: registration + code, map: { mappings: "" } };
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
        return { code: actionStubs(path, exports.names), map: null };
      },
    },
  };
}
