import type { HandlerClass } from "@efkit/events";
import { EventModule, eventName } from "@efkit/events";

export function prepareMessageRouting(handlers: readonly HandlerClass[]) {
  const names = new Set<string>();
  let namespaced = false;
  for (const handler of handlers) {
    const event = EventModule.getEvent(handler);
    if (event !== undefined) {
      const name = eventName(event);
      names.add(name);
      namespaced ||= name.startsWith("messaging:");
    }
  }
  return (key: unknown): unknown => {
    if (!namespaced || typeof key !== "string" || key.startsWith("messaging:")) {
      return key;
    }
    const canonical = `messaging:${key}`;
    return names.has(key) && !names.has(canonical) ? key : canonical;
  };
}
