import { Context } from "effect";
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
