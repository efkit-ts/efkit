import type { EventOrder } from "../types/events.js";

export function ordered<T extends EventOrder>(entries: readonly T[]): T[] {
  const list: T[] = [];
  for (const entry of entries) {
    if (entry.prepend) {
      list.unshift(entry);
    } else {
      list.push(entry);
    }
  }
  return list.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
}
