import type { ChangeOptions, Tracked } from "@efkit/change-tracker";
import { ChangeTrackerService } from "@efkit/change-tracker";

/** `track()` without an application: the tracking itself needs no handlers. */
const tracker = new ChangeTrackerService([]);

export function track<T extends object>(entity: T, options?: ChangeOptions<T>): Tracked<T>;
export function track<T extends object>(entity: null, options?: ChangeOptions<T>): Tracked<T>;
export function track(
  entity: object | null | undefined,
  options?: ChangeOptions<object>,
): Tracked<object> {
  return tracker.track(entity as object, options);
}
