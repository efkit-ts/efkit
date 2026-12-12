import { JsonPointer } from "effect";

/** Splits a JSON Pointer into its reference tokens. The root pointer is empty and names no token. */
export function pointerTokens(pointer: string): readonly string[] {
  const shown = JSON.stringify(pointer);
  if (pointer !== "" && !pointer.startsWith("/")) {
    throw new TypeError(`Invalid JSON Pointer ${shown}: it starts with "/"`);
  }
  if (/~(?![01])/.test(pointer)) {
    throw new TypeError(`Invalid JSON Pointer ${shown}: "~" escapes as "~0" or "~1"`);
  }
  return pointer === "" ? [] : pointer.slice(1).split("/").map(JsonPointer.unescapeToken);
}
