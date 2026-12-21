import type { Environment } from "@efkit/ui-platform-ripple/environment";
import type { Context } from "effect";
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/environment";

/** Resolves a service from the page environment synchronously, when the page provides it. */
export function useService<I, S>(token: Context.Key<I, S>): S | undefined {
  const environment = RippleUiEnvironment.get() as Environment | undefined;
  return environment?.resolve(token);
}
