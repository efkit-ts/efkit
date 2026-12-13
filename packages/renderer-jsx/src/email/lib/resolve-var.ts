import { closingParen } from "./closing-paren.js";
import { splitTopLevel } from "./split-top-level.js";

type Scope = ReadonlyMap<string, string>;

/** Replaces each `var()` with the value from the first scope that declares its property, or with its fallback. */
export function resolveVar(value: string, scopes: readonly Scope[]): string {
  let from = 0;
  for (let round = 0; round < 64; round++) {
    const open = findVar(value, from);
    const close = open === -1 ? -1 : closingParen(value, open + 3);
    if (close === -1) {
      return value;
    }
    const [name = "", ...fallback] = splitTopLevel(value.slice(open + 4, close), ",");
    const property = name.trim();
    const declared = scopes.find((scope) => scope.has(property))?.get(property);
    const replacement = declared ?? (fallback.length > 0 ? fallback.join(",").trim() : undefined);
    if (replacement === undefined) {
      from = close + 1;
    } else {
      value = value.slice(0, open) + replacement + value.slice(close + 1);
    }
  }
  return value;
}

function findVar(value: string, from: number): number {
  for (let at = value.indexOf("var(", from); at !== -1; at = value.indexOf("var(", at + 1)) {
    if (!/[\w-]/.test(value.charAt(at - 1))) {
      return at;
    }
  }
  return -1;
}
