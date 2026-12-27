import { hookRuntime } from "@efkit/ui-platform-lit/hooks";

/** Runs an effect after the component's render and cleans it up before the next run or unmount. */
export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void {
  hookRuntime.useEffect(effect, deps);
}
