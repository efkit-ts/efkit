import type { SyntaxNode } from "@efkit/vite/syntax";
import { inlineActionsPlugin } from "@efkit/vite";
import { parse } from "ripple/compiler";
import { inlineActionsRenderer } from "./inline-actions-renderer.js";

/** The compile step of `useDispatcher` and `useServerAction` for `.tsrx` files. */
export const rippleInlineActions = () =>
  inlineActionsPlugin({
    include: /\.tsrx$/,
    parse: (code, id) => parse(code, id) as unknown as SyntaxNode,
    renderer: inlineActionsRenderer,
  });
