import type { Plugin } from "vite";
import type { SyntaxNode } from "../syntax/index.js";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { serverHotModule } from "../services/server-hot-module.js";

/**
 * While `vite` serves, a component module the application renders on the server accepts its own
 * hot updates, so a change to a component replaces it in the running application rather than
 * restarting it. A renderer whose components are `.ts` files, beside the application's services,
 * keeps the restart.
 */
export function efkitServerHot(options: Pick<ResolvedEfkitOptions, "renderer">): Plugin {
  const { extension } = options.renderer;
  const components = new RegExp(`\\.${extension}$`);
  return {
    name: "efkit:server-hot",
    apply: "serve",
    enforce: "post",
    applyToEnvironment: (environment) =>
      environment.config.consumer === "server" && !/^[cm]?[jt]s$/.test(extension),
    transform: {
      filter: { id: { include: components, exclude: /node_modules/ } },
      handler(code) {
        const result = serverHotModule(code, this.parse(code) as unknown as SyntaxNode);
        return result === undefined ? null : { code: result, map: null };
      },
    },
  };
}
