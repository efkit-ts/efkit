import { Context } from "effect";
import type { Token } from "../types/core.js";

export function tokenName(token: Token): string {
  return Context.isKey(token)
    ? token.key
    : typeof token === "symbol"
      ? token.toString()
      : token.name;
}
