import type { Children } from "@kitajs/html";
import { contentsToString } from "@kitajs/html";
import type { JsxInput } from "../types/jsx-renderer.js";

/** Evaluates a component with its props, or already evaluated children, into HTML. */
export async function renderJsx<P extends object>(input: JsxInput<P>, props?: P): Promise<string> {
  const html = typeof input === "function" ? input({ ...(props as P) }) : input;
  return contentsToString([html as Children]);
}
