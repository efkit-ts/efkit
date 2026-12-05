import { Context } from "effect";

const keys = new Map<string, Context.Key<never, unknown>>();
const pattern = /^[A-Za-z][A-Za-z0-9_-]*$/;

/** One Effect key per connection name; the key id names the connection in bootstrap errors. */
export function connectionKey<T>(orm: string, name: string): Context.Key<never, T> {
  if (!pattern.test(name)) {
    throw new TypeError(`Invalid ${orm} connection name: ${name}`);
  }
  const id = `efkit/${orm}/connection/${name}`;
  let key = keys.get(id);
  if (!key) {
    key = Context.Service<never, unknown>(id);
    keys.set(id, key);
  }
  return key as Context.Key<never, T>;
}
