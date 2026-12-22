import type { EventBus, EventLifecycle } from "@efkit/event-bus";
import { createBus } from "@efkit/event-bus";
import type { CreateEventBusOptions } from "../types/event-bus.js";

/**
 * Builds a standalone UI event bus for one lifecycle. The bus owns the handler
 * and middleware instances it creates and needs no `EventModule`, application
 * or module graph.
 */
export function createEventBus(
  lifecycle: EventLifecycle,
  options: CreateEventBusOptions = {},
): EventBus {
  return createBus(lifecycle, options);
}
