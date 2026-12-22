import type { Plugin, ResolvedConfig, Rollup } from "vite";
import { relative, sep } from "node:path";
import type { SyntaxNode } from "../syntax/index.js";
import type { InlineActionRenderer } from "../types/inline-action-renderer.js";
import { inlineActions } from "../services/inline-actions.js";

export interface InlineActionsPluginOptions {
  /** The renderer's component files. */
  readonly include: RegExp;
  /** The program of a component file, as the renderer's compiler parses it. */
  readonly parse: (code: string, id: string, context: Rollup.TransformPluginContext) => SyntaxNode;
  readonly renderer: InlineActionRenderer;
}

/**
 * Server functions: `useDispatcher(Action)` in a component compiles into a server function that
 * dispatches the action, and `useServerAction(function* () { "use server"; … })` keeps its function
 * on the server. The browser calls them through the platform's action route.
 */
export function inlineActionsPlugin(options: InlineActionsPluginOptions): Plugin {
  let config: ResolvedConfig;
  return {
    name: "efkit:inline-actions",
    enforce: "pre",
    configResolved(resolved) {
      config = resolved;
    },
    transform: {
      filter: {
        id: { include: options.include, exclude: /node_modules/ },
        code: /useDispatcher|useServerAction/,
      },
      handler(code, id) {
        try {
          const path = `/${relative(config.root, id).split(sep).join("/")}`;
          const result = inlineActions({
            source: code,
            program: options.parse(code, id, this),
            path,
            client: this.environment.config.consumer === "client",
            renderer: options.renderer,
          });
          return result === undefined ? null : { code: result, map: null };
        } catch (error) {
          return this.error(`${id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      },
    },
  };
}
