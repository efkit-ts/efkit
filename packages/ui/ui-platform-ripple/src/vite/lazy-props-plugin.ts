import type { SyntaxNode } from "@efkit/vite/syntax";
import type { Plugin } from "vite";
import { parse } from "ripple/compiler";
import { lazyProps } from "./lazy-props.js";

/**
 * Makes the components of a `.tsrx` module read their props where they are used, so a page, a
 * layout or a slot that stays mounted follows its new props in place.
 */
export function lazyPropsPlugin(): Plugin {
  return {
    name: "efkit:ripple-lazy-props",
    enforce: "pre",
    transform: {
      filter: { id: { include: /\.tsrx$/, exclude: /node_modules/ } },
      handler(code, id) {
        try {
          const result = lazyProps(code, parse(code, id) as unknown as SyntaxNode);
          return result === undefined ? null : { code: result, map: null };
        } catch (error) {
          return this.error(`${id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      },
    },
  };
}
