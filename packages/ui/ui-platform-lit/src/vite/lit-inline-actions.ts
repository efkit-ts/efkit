import type { SyntaxNode } from "@efkit/vite/syntax";
import { inlineActionsPlugin } from "@efkit/vite";
import { litInlineActionsRenderer } from "./inline-actions-renderer.js";

/** Compiles `useDispatcher` and `useServerAction(this, fn)` calls in Lit `.ts` component files. */
export const litInlineActions = () =>
  inlineActionsPlugin({
    include: /\.[cm]?tsx?$/,
    parse: (code, _id, context) =>
      context.parse(code, { lang: _id.endsWith("x") ? "tsx" : "ts" }) as unknown as SyntaxNode,
    renderer: litInlineActionsRenderer,
  });
