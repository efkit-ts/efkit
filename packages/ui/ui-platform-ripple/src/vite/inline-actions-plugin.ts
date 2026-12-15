import type { SyntaxNode } from "@efkit/vite/syntax";
import type { Plugin, ResolvedConfig } from "vite";
import { relative, sep } from "node:path";
import { parse } from "ripple/compiler";
import { inlineActions } from "./inline-actions.js";

/**
 * Inline server actions: a function whose body starts with `"use server"`, inside a component,
 * stays on the server and is called from the browser through the platform's action route.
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
      filter: { id: { include: /\.tsrx$/, exclude: /node_modules/ }, code: "use server" },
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
