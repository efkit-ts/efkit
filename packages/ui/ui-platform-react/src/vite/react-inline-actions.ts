import type { SyntaxNode } from "@efkit/vite/syntax";
import { inlineActionsPlugin } from "@efkit/vite";
import { reactInlineActionsRenderer } from "./inline-actions-renderer.js";

/**
 * The compile step of `useDispatcher` and `useServerAction` for a React component file, `.tsx`
 * or `.ts`, read as it is on disk: Vite's parser sees the JSX before any plugin compiles it.
 */
export const reactInlineActions = () =>
  inlineActionsPlugin({
    include: /\.[cm]?tsx?$/,
    parse: (code, _id, context) => context.parse(code, { lang: "tsx" }) as unknown as SyntaxNode,
    renderer: reactInlineActionsRenderer,
  });
