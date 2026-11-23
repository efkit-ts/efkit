import type { EventOrder } from "../types/events.js";

export function registrationOrder(order: EventOrder): EventOrder {
  if (order.priority !== undefined && !Number.isFinite(order.priority)) {
    throw new TypeError("Event priority must be finite");
  }
  if (order.prepend !== undefined && typeof order.prepend !== "boolean") {
    throw new TypeError("Event prepend must be a boolean");
  }
  if (order.defer !== undefined && order.defer !== true) {
    throw new TypeError("Event defer must be true when present");
  }
  return Object.freeze({ ...order });
}
