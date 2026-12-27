import * as Context from "effect/Context";
import type { Token } from "../types/core.js";

export function tokenName(token: Token): string {
  if (Context.isKey(token)) {
    return token.key;
  }
  if (typeof token === "symbol") {
    return token.toString();
  }
  return token.name;
}
