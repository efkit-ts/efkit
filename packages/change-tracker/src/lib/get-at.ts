import { pointerTokens } from "./pointer-tokens.js";

/** The value a document holds at a JSON Pointer, or `undefined` when the path stops short of it. */
export function getAt(document: object, pointer: string): unknown {
  let node: unknown = document;
  for (const token of pointerTokens(pointer)) {
    if (node === null || typeof node !== "object" || !Object.hasOwn(node, token)) {
      return undefined;
    }
    node = (node as Record<string, unknown>)[token];
  }
  return node;
}
