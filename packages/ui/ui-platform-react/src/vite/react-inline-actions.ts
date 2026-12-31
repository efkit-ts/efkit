import type { SyntaxNode } from "@efkit/vite/syntax";
import { inlineActionsPlugin } from "@efkit/vite";
import { reactInlineActionsRenderer } from "./inline-actions-renderer.js";

/**
 * The compile step of `useDispatcher` and `useServerAction` for a React component file matched by
 * `include`, read as JSX: a `.tsx` file as it is on disk, a file of another extension after the
 * renderer's plugin compiled it.
 */
export const reactInlineActions = (include = /\.[cm]?tsx?$/) =>
  inlineActionsPlugin({
    include,
    parse: (code, _id, context) => context.parse(code, { lang: "tsx" }) as unknown as SyntaxNode,
    renderer: reactInlineActionsRenderer,
  });
