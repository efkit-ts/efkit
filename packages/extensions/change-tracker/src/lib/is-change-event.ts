import type { ChangeEvent } from "../types/events.js";

/** Whether `value` came from `createChangeEvent`. */
export function isChangeEvent(value: unknown): value is ChangeEvent<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as ChangeEvent).id === "symbol" &&
    typeof (value as ChangeEvent).predicate === "function"
  );
}
