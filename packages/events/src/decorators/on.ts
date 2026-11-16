import { metadata, SetMetadata } from "@effex/core/extension";
import { eventMetadata } from "../metadata/metadata-keys.js";
import type { Class } from "@effex/core/contracts";
import type { HandlerClass } from "../types/events.js";

export function On(event: Class<object> | symbol) {
  const set = SetMetadata(eventMetadata.event, event);
  return (target: HandlerClass): void => {
    if (metadata.has(eventMetadata.event, target)) {
      throw new Error(`${target.name} already has an @On declaration`);
    }
    set(target);
  };
}
