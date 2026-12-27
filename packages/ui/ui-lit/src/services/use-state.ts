import { hookRuntime } from "@efkit/ui-platform-lit/hooks";

/** Component-local state in a Lit functional component. */
export function useState<T>(initial: T | (() => T)): [T, (next: T | ((previous: T) => T)) => void] {
  return hookRuntime.useState(initial);
}
