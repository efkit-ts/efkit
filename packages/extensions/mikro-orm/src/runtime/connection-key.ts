import { Context } from "effect";
import { assertConnectionName } from "./connection-name.js";

const keys = new Map<string, Context.Key<never, unknown>>();

/** One Effect key per connection name; the key id names the connection in bootstrap errors. */
export function connectionKey<T>(orm: string, name: string): Context.Key<never, T> {
  assertConnectionName(name);
  const id = `efkit/${orm}/connection/${name}`;
  let key = keys.get(id);
  if (!key) {
    key = Context.Service<never, unknown>(id);
    keys.set(id, key);
  }
  return key as Context.Key<never, T>;
}
