import type { Class } from "@efkit/utils";
import * as Context from "effect/Context";
import type { Token } from "../types/core.js";

const classes = new WeakMap<Class, Context.Key<never, unknown>>();
const tokens = new Map<symbol, Context.Key<never, unknown>>();
const owners = new Map<string, Token>();
let sequence = 0;

/**
 * The keys `serviceKey` minted for classes and symbol tokens, and the token behind each key id.
 * Nothing provides these keys through an Effect context: core resolves the token when a factory
 * reads one, and a class instance reads its bound value.
 */
export const serviceKeys = {
  forClass(token: Class): Context.Key<never, unknown> {
    let key = classes.get(token);
    if (!key) {
      key = Context.Service<never, unknown>(`efkit/class-service/${token.name}#${sequence++}`);
      classes.set(token, key);
      owners.set(key.key, token);
    }
    return key;
  },
  forToken(token: symbol): Context.Key<never, unknown> {
    let key = tokens.get(token);
    if (!key) {
      key = Context.Service<never, unknown>(
        `efkit/token-service/${token.description ?? "token"}#${sequence++}`,
      );
      tokens.set(token, key);
      owners.set(key.key, token);
    }
    return key;
  },
  /** The token core manages under a `Context` key id, if any. */
  tokenOf(id: string): Token | undefined {
    return owners.get(id);
  },
};
