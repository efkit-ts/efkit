import * as Context from "effect/Context";
import type { Token } from "../types/core.js";

export function isReadonlyToken(token: Token, tokens: ReadonlySet<Token> | undefined): boolean {
  if (!tokens) {
    return false;
  }
  if (tokens.has(token)) {
    return true;
  }
  if (!Context.isKey(token)) {
    return false;
  }
  for (const candidate of tokens) {
    if (Context.isKey(candidate) && candidate.key === token.key) {
      return true;
    }
  }
  return false;
}
