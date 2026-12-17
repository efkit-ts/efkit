import type { SyntaxNode } from "@efkit/vite/syntax";
import type { Plugin, ResolvedConfig } from "vite";
import { relative, sep } from "node:path";
import { parse } from "ripple/compiler";
import { inlineActions } from "./inline-actions.js";

/**
 * Server functions: `useDispatcher(Action)` in a component compiles into a server function that
 * dispatches the action, and `useServerAction(function* () { "use server"; … })` keeps its function
 * on the server. The browser calls them through the platform's action route.
 */
export function inlineActionsPlugin(): Plugin {
  let config: ResolvedConfig;
  return {
    name: "efkit:inline-actions",
    enforce: "pre",
    configResolved(resolved) {
      config = resolved;
    },
    transform: {
      filter: {
        id: { include: /\.tsrx$/, exclude: /node_modules/ },
        code: /useDispatcher|useServerAction/,
      },
      handler(code, id) {
        try {
          const path = `/${relative(config.root, id).split(sep).join("/")}`;
          const result = inlineActions({
            source: code,
            program: parse(code, id) as unknown as SyntaxNode,
            path,
            client: this.environment.config.consumer === "client",
          });
          return result === undefined ? null : { code: result, map: null };
        } catch (error) {
          return this.error(`${id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      },
    },
  };
}
