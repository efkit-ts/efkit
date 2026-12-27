import type { Plugin, ResolvedConfig } from "vite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { listSourceFiles } from "../lib/list-source-files.js";
import { virtualIds } from "../lib/virtual-ids.js";

const registration = (options: ResolvedEfkitOptions) =>
  [
    `import { registerServerFunctions as __efkitRegister } from "${options.renderer.runtime}";`,
    `import { serverFunctions as __efkitServerFunctions } from "${virtualIds.actions}";`,
    `import { scripts as __efkitScripts, styles as __efkitStyles } from "${virtualIds.assets}";`,
    `__efkitRegister(__efkitServerFunctions, { scripts: __efkitScripts, styles: __efkitStyles });`,
    "",
  ].join("\n");

/** Every component, imported by name: the server functions the project holds now. */
function actionsModule(options: ResolvedEfkitOptions, root: string): string {
  const components = listSourceFiles(root, /./, {
    extensions: [options.renderer.extension],
  }).filter((file) => {
    const source = readFileSync(join(root, file.replace(/^\//, "")), "utf8");
    return source.includes("useDispatcher") || source.includes("useServerAction");
  });
  const imports = components.map(
    (file, index) => `import * as __module${index} from ${JSON.stringify(file)};`,
  );
  const entry = (file: string, index: number) => `${JSON.stringify(file)}: __module${index}`;
  return `${imports.join("\n")}
const components = { ${components.map((file, index) => entry(file, index)).join(", ")} };
const declared = ${options.renderer.componentFunctions};
export const serverFunctions = Object.fromEntries(
  Object.entries(components)
    .map(([path, module]) => [path, declared(module)])
    .filter(([, functions]) => Object.keys(functions).length > 0),
);`;
}

/**
 * Server actions: `virtual:efkit/actions` gathers the server functions every component declares
 * (`useServerAction` compiles into one), and the server entry registers them with the runtime,
 * which serves them to the browser, beside the browser's scripts and stylesheets from
 * `virtual:efkit/assets`, which the head of every document carries.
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
      return id === virtualIds.actions ? actionsModule(options, config.root) : undefined;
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
        return null;
      },
    },
  };
}
