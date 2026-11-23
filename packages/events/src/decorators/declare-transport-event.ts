import { metadata, SetMetadata } from "@effex/core/extension";
import { eventMetadata } from "../metadata/metadata-keys.js";
import { registrationOrder } from "../events/registration-order.js";
import type { EventOrder, HandlerClass } from "../types/events.js";

/**
 * Internal seam for transports that own their own routing identity (HTTP
 * request dispatch, CLI commands, gRPC methods): registers under an explicit
 * symbol key. Not part of the public string-only `@On` surface.
 */
export function declareTransportEvent(
  event: symbol,
  options: EventOrder = {},
): (target: HandlerClass) => void {
  const order = registrationOrder(options);
  const set = SetMetadata(eventMetadata.event, event);
  return (target: HandlerClass) => {
    if (metadata.has(eventMetadata.event, target)) {
      throw new Error(`${target.name} already has an @On declaration`);
    }
    set(target);
    SetMetadata(eventMetadata.order, order)(target);
  };
}
