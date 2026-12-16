import type { Environment, Work } from "@efkit/ui-platform";
import { RippleUiEnvironment } from "./ripple-environment.js";

/**
 * A callback for an event handler. An Effect or generator it returns runs in the page's
 * environment; a promise it returns, such as a Ripple server function on the client, is awaited.
 */
export function useEffectCallback<Arguments extends readonly unknown[], Result>(
  callback: (...args: Arguments) => Work<Result> | PromiseLike<Result>,
): (...args: Arguments) => Promise<Result> {
  const environment: Environment = RippleUiEnvironment.get();
  return (...args) => environment.run(() => callback(...args) as Work<Result>);
}
