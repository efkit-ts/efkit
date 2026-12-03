import type { Class } from "@effex/utils";
import { Context } from "effect";
import { serviceBindings } from "./service-bindings.js";

const keys = new WeakMap<Class, Context.Key<never, unknown>>();
let sequence = 0;

/**
 * The class service `token`, for `yield* serviceKey(Token)` in generator methods and
 * `Effect.gen`. Effex binds the value when it constructs the instance; the unbound key
 * reads the Effect context.
 */
export function serviceKey<T>(token: Class<T>): Context.Key<never, T>;
/** The compiler-emitted form: the binding of an Effex-constructed `receiver`, else the key. */
export function serviceKey<T>(token: Class<T>, receiver: unknown): Iterable<never, T>;
export function serviceKey(
  token: Class,
  receiver?: unknown,
): Context.Key<never, unknown> | Iterable<never, unknown> {
  if (typeof token !== "function" || Context.isKey(token)) {
    throw new TypeError(
      Context.isKey(token)
        ? "serviceKey requires a class or abstract class; yield the native Effect service key directly"
        : "serviceKey requires a class or abstract class",
    );
  }
  let key = keys.get(token);
  if (!key) {
    key = Context.Service<never, unknown>(`effex/class-service/${token.name}#${sequence++}`);
    keys.set(token, key);
  }
  if (receiver !== null && typeof receiver === "object") {
    return serviceBindings.lookup(receiver, token) ?? key;
  }
  return key;
}
