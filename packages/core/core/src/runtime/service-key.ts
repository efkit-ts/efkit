import type { Class, TypedToken } from "@efkit/utils";
import * as Context from "effect/Context";
import type { Token } from "../types/core.js";
import { serviceBindings } from "./service-bindings.js";
import { serviceKeys } from "./service-keys.js";

/**
 * The `Context` key behind a token, for `yield* serviceKey(token)` in `use` generators: core
 * resolves the token and hands the value back. A native Effect key is returned as is.
 */
export function serviceKey<I, T>(token: Context.Key<I, T>): Context.Key<I, T>;
/**
 * The class service key, for `yield* serviceKey(Token)` in generator methods and `Effect.gen`.
 * Efkit binds the value when it constructs the instance; the unbound key reads the Effect context.
 */
export function serviceKey<T>(token: Class<T>): Context.Key<never, T>;
export function serviceKey<T>(token: TypedToken<T>): Context.Key<never, T>;
export function serviceKey<T>(token: Token<T>): Context.Key<never, T>;
/** The compiler-emitted form: the binding of an Efkit-constructed `receiver`, else the key. */
export function serviceKey<T>(token: Class<T>, receiver: unknown): Iterable<never, T>;
export function serviceKey<T>(token: TypedToken<T>, receiver: unknown): Iterable<never, T>;
export function serviceKey(
  token: Token<unknown>,
  receiver?: unknown,
): Context.Key<unknown, unknown> | Iterable<never, unknown> {
  if (Context.isKey(token)) {
    return token;
  }
  if (typeof token === "symbol") {
    // A constructed instance may hold a lazily resolved binding for the token.
    const bound =
      receiver !== null && typeof receiver === "object"
        ? serviceBindings.lookup(receiver, token)
        : undefined;
    return bound ?? serviceKeys.forToken(token);
  }
  if (typeof token !== "function") {
    throw new TypeError("serviceKey requires a class, abstract class, symbol token or Effect key");
  }
  const key = serviceKeys.forClass(token);
  if (receiver !== null && typeof receiver === "object") {
    return serviceBindings.lookup(receiver, token) ?? key;
  }
  return key;
}
